import { createAuthClient } from "better-auth/react";

/** Sign-in, through the server's /api/auth routes on the same origin. */
export const authClient = createAuthClient({ baseURL: window.location.origin });
