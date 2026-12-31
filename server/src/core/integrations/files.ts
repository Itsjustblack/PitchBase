import type { SupabaseClient } from "@supabase/supabase-js";

/** Private bucket in Supabase Storage. */
const BUCKET = "supporting-files";

export type Files = {
  download(path: string): Promise<Buffer>;
  remove(path: string): Promise<void>;
  /** A URL the browser can PUT the file to directly; valid for 2 hours. `upsert` lets a retry reuse the same path. */
  createSignedUploadUrl(path: string): Promise<{ signedUrl: string; token: string }>;
};

export function supabaseFiles(supabase: SupabaseClient): Files {
  const bucket = () => supabase.storage.from(BUCKET);
  return {
    async download(path) {
      const { data, error } = await bucket().download(path);
      if (error) throw error;
      return Buffer.from(await data.arrayBuffer());
    },
    async remove(path) {
      const { error } = await bucket().remove([path]);
      if (error) throw error;
    },
    async createSignedUploadUrl(path) {
      const { data, error } = await bucket().createSignedUploadUrl(path, { upsert: true });
      if (error) throw error;
      return { signedUrl: data.signedUrl, token: data.token };
    },
  };
}
