// Connect a USB-debuggable Android phone to the local apps AND direct file storage.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const executable = process.platform === 'win32' ? 'adb.exe' : 'adb';
const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
const sdkAdb = sdk ? path.join(sdk, 'platform-tools', executable) : undefined;
const adb =
  process.argv[2] ?? process.env.ADB_PATH ?? (sdkAdb && existsSync(sdkAdb) ? sdkAdb : executable);

function run(args) {
  return execFileSync(adb, args, { encoding: 'utf8', windowsHide: true }).trim();
}

try {
  const devices = run(['devices'])
    .split(/\r?\n/)
    .map((line) => line.trim().split(/\s+/))
    .filter(([, status]) => status === 'device')
    .map(([serial]) => serial);
  const serial = process.env.ANDROID_SERIAL ?? (devices.length === 1 ? devices[0] : undefined);
  if (!serial || !devices.includes(serial)) {
    throw new Error(
      devices.length > 1
        ? 'More than one phone is connected. Set ANDROID_SERIAL to the phone to test.'
        : 'No authorised phone found. Unlock the phone, enable USB debugging and accept its authorisation prompt.',
    );
  }

  // The browser calls the apps on 3000–3002, but local signed upload/download URLs use API port 4000.
  // Forwarding only the web app makes sign-in work while every photo upload fails.
  for (const port of [3000, 3001, 3002, 4000]) {
    run(['-s', serial, 'reverse', `tcp:${port}`, `tcp:${port}`]);
  }
  console.log(
    'USB connections ready: resident :3000, office :3001, provider :3002, files/API :4000.',
  );
  console.log('With the local servers running, open http://localhost:3000 on the phone.');
  console.log('Keep USB connected. Run this again after reconnecting the phone.');
} catch (error) {
  console.error(
    error.code === 'ENOENT'
      ? 'ADB was not found. Set ADB_PATH or pass the adb executable path as the first argument.'
      : error.message,
  );
  process.exitCode = 1;
}
