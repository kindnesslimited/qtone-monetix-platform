/** Publish only reviewed, explicitly listed brochure files to durable App Storage. */
import { resolve } from "node:path";
import { readFile } from "node:fs/promises";
import { brochureFiles, brochureObject, brochureTypes } from "../artifacts/api-server/src/lib/brochure-assets";

const source = (brand: string, filename: string) => {
  if (brand === "monetix" && filename === "Monetix_Member_Creator_Guide.pdf")
    return "generated-artifacts/monetix-creator-guide/Monetix_Member_Creator_Guide.pdf";
  if (brand === "qtone" && ["QTONE_Member_Creator_Guide_and_Advertising_Script.pdf", "QTONE-Rwanda-Creator-Economy.pdf"].includes(filename))
    return "generated-artifacts/qtone-creator-guide/QTONE_Member_Creator_Guide_and_Advertising_Script.pdf";
  if (filename === "cover.jpg") return `generated-artifacts/${brand}-business/presentation-cover.jpg`;
  if (filename.endsWith(".pptx")) {
    if (filename.startsWith("QTONE-Ubukungu")) return ".local/outputs/QTONE-Ubukungu-Bw-Abahanzi.pptx";
    return `.local/outputs/${filename}`;
  }
  const rw = filename.startsWith("QTONE-Ubukungu") || filename.startsWith("QTONE-Amahirwe");
  return `generated-artifacts/${brand}-business${rw ? "-rw" : ""}/${filename}`;
};

// Read every source before publishing, so a missing export cannot produce a partial pack.
async function publish() {
  const entries = process.argv.includes("--monetix-guide-only")
    ? [["monetix", ["Monetix_Member_Creator_Guide.pdf"]]] as [string, readonly string[]][]
    : process.argv.includes("--guide-only")
    ? [["qtone", ["QTONE_Member_Creator_Guide_and_Advertising_Script.pdf"]]] as [string, readonly string[]][]
    : Object.entries(brochureFiles);
  const assets = await Promise.all(entries.flatMap(([brand, names]) =>
    names.map(async filename => ({ brand, filename, bytes: await readFile(resolve(source(brand, filename))) })),
  ));
  for (const asset of assets) {
    const file = brochureObject(asset.brand, asset.filename)!;
    await file.save(asset.bytes, {
      resumable: false,
      metadata: { contentType: brochureTypes[asset.filename.split(".").pop()!], cacheControl: "public, max-age=3600" },
    });
    if (asset.brand === "qtone" && asset.filename === "QTONE_Member_Creator_Guide_and_Advertising_Script.pdf") {
      await file.bucket.file("public/brochures/qtone/QTONE-Rwanda-Creator-Economy.pdf").save(asset.bytes, {
        resumable: false, metadata: { contentType: "application/pdf", cacheControl: "public, max-age=300, must-revalidate" },
      });
    }
    console.log(`${asset.brand}/${asset.filename}: ${asset.bytes.length} bytes published`);
  }
}
publish().catch(() => { console.error("Brochure publication failed. Check source exports and storage availability."); process.exitCode = 1; });
