/**
 * Import this first in the serverless entry. A deployed build is production,
 * whatever NODE_ENV is set to in the host's settings: with any other value, API
 * errors carry stack traces and the guard against dev sign-in is off.
 */
process.env.NODE_ENV = "production";

export {};
