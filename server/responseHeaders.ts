import type { RequestHandler } from 'express';

/** Browser protections that preserve same-origin camera and microphone access. */
export const productionResponseHeaders: RequestHandler = (_request, response, next) => {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.setHeader('X-Frame-Options', 'SAMEORIGIN');
  response.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
  next();
};
