declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    SHELTER_OWNER_EMAIL?: string;
  }
}
