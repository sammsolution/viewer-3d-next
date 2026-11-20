import { readFile } from "node:fs/promises";
import { join } from "node:path";

export async function GET() {
  const drawingPath = join(
    process.cwd(),
    "app",
    "assets",
    "road_model.dwg",
  );
  const drawing = await readFile(drawingPath);

  return new Response(new Uint8Array(drawing), {
    headers: {
      "Cache-Control": "public, max-age=3600",
      "Content-Disposition": 'inline; filename="road_model.dwg"',
      "Content-Type": "application/acad",
    },
  });
}
