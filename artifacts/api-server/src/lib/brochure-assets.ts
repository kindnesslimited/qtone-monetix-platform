import { Storage } from "@google-cloud/storage";

// Use the same managed sidecar credentials as QTONE media storage.
const storage = new Storage({
  credentials: {
    audience: "replit",
    subject_token_type: "access_token",
    token_url: "http://127.0.0.1:1106/token",
    type: "external_account",
    credential_source: {
      url: "http://127.0.0.1:1106/credential",
      format: { type: "json", subject_token_field_name: "access_token" },
    },
    universe_domain: "googleapis.com",
  },
  projectId: "",
});

export const brochureFiles: Record<string, readonly string[]> = {
  qtone: [
    "QTONE_Member_Creator_Guide_and_Advertising_Script.pdf",
    "cover.jpg",
    "QTONE-Rwanda-Creator-Economy.pdf",
    "QTONE-Rwanda-Creator-Economy.docx",
    "QTONE-Rwanda-Creator-Economy.pptx",
    "QTONE-Government-Youth-Opportunity-Brief.pdf",
    "QTONE-Ubukungu-Bw-Abahanzi.pdf",
    "QTONE-Ubukungu-Bw-Abahanzi.docx",
    "QTONE-Ubukungu-Bw-Abahanzi.pptx",
    "QTONE-Amahirwe-Y-Urubyiruko.pdf",
  ],
  monetix: [
    "Monetix_Member_Creator_Guide.pdf",
    "cover.jpg",
    "Monetix-Business-Overview.pdf",
    "Monetix-Business-Overview.docx",
    "Monetix-Business-Overview.pptx",
  ],
};

export const brochureTypes: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  jpg: "image/jpeg",
};

export function brochureObject(brand: string, filename: string) {
  if (!Object.hasOwn(brochureFiles, brand) || !brochureFiles[brand].includes(filename)) return null;
  const bucket = process.env.DEFAULT_OBJECT_STORAGE_BUCKET_ID?.trim();
  if (!bucket) throw new Error("Brochure storage is not configured.");
  const currentFile = brand === "qtone" && filename === "QTONE-Rwanda-Creator-Economy.pdf"
    ? "QTONE_Member_Creator_Guide_and_Advertising_Script.pdf" : filename;
  return storage.bucket(bucket).file(`public/brochures/${brand}/${currentFile}`);
}
