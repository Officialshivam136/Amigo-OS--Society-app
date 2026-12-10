import fs from 'node:fs';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  Controller,
  Get,
  HttpException,
  Inject,
  Param,
  Put,
  Req,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { sniffMime } from '@amigo/shared';
import { Public } from '../common/decorators';
import { LocalStorage } from './local-storage';
import { STORAGE } from './storage';

const err = (status: number, code: string, message: string) =>
  new HttpException({ code, message }, status);

/**
 * Local-disk stand-in for S3 presigned URLs (development). Authority comes from the signed, expiring token in the URL,
 * which is only handed out after an authorization check. Not mounted when a cloud driver is used.
 */
@ApiExcludeController()
@Public()
@Controller('storage')
export class StorageController {
  private readonly storage: LocalStorage;

  constructor(@Inject(STORAGE) driver: unknown) {
    // With a cloud bucket the browser talks to the bucket directly and these routes do nothing.
    this.storage = driver as LocalStorage;
    this.local = driver instanceof LocalStorage;
  }

  private readonly local: boolean;

  private requireLocal() {
    if (!this.local) throw err(404, 'NOT_FOUND', 'Not found.');
  }

  @Put('upload/:token')
  async upload(@Param('token') token: string, @Req() req: Request) {
    this.requireLocal();
    const claims = this.storage.verify(token, 'PUT');
    if (!claims)
      throw err(403, 'UPLOAD_LINK_INVALID', 'This upload link is invalid or has expired.');
    if (req.headers['content-type'] !== claims.t) {
      throw err(415, 'UNSUPPORTED_MEDIA', 'The file type does not match what was declared.');
    }
    const max = claims.x ?? 0;
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > max)
      throw err(413, 'PAYLOAD_TOO_LARGE', 'That file is too large.');

    const finalPath = this.storage.pathFor(claims.k);
    await fs.promises.mkdir(path.dirname(finalPath), { recursive: true });
    const tmp = `${finalPath}.part`;

    let received = 0;
    const limiter = new Transform({
      transform(chunk: Buffer, _enc, cb) {
        received += chunk.length;
        if (received > max) cb(err(413, 'PAYLOAD_TOO_LARGE', 'That file is too large.'));
        else cb(null, chunk);
      },
    });

    try {
      await pipeline(req, limiter, fs.createWriteStream(tmp, { flags: 'w' }));
      if (received === 0) throw err(400, 'EMPTY_FILE', 'The file is empty.');
      // The declared type is only a claim: check the real bytes.
      const fd = await fs.promises.open(tmp, 'r');
      const head = Buffer.alloc(16);
      const { bytesRead } = await fd.read(head, 0, 16, 0);
      await fd.close();
      if (sniffMime(head.subarray(0, bytesRead)) !== claims.t) {
        throw err(415, 'UNSUPPORTED_MEDIA', 'That file is not a valid photo or video.');
      }
      await fs.promises.rename(tmp, finalPath);
    } catch (e) {
      await fs.promises.rm(tmp, { force: true });
      throw e;
    }
    return { size: received };
  }

  @Get('download/:token')
  async download(@Param('token') token: string, @Res({ passthrough: true }) res: Response) {
    this.requireLocal();
    const claims = this.storage.verify(token, 'GET');
    if (!claims) throw err(403, 'DOWNLOAD_LINK_INVALID', 'This link is invalid or has expired.');
    const file = this.storage.pathFor(claims.k);
    const stat = await fs.promises.stat(file).catch(() => null);
    if (!stat) throw err(404, 'NOT_FOUND', 'File not found.');
    res.set({
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      // The web apps are on other origins and embed these in <img>/<video>.
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'Content-Length': String(stat.size),
    });
    const safeName = (claims.f ?? 'file').replace(/[^\w.\- ]/g, '_');
    return new StreamableFile(fs.createReadStream(file), {
      type: claims.t,
      disposition: `inline; filename="${safeName}"`,
    });
  }
}
