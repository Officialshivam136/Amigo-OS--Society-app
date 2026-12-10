import { createAuthRoutes } from '@amigo/web-core/server';

export const APP_NAME = 'provider';
export const routes = createAuthRoutes(APP_NAME);
