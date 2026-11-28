import { z } from "zod";
// Only bounded raster uploads. Remote URLs and SVG are never accepted.
export const profileImage = z.string().max(180000).refine(value => {
  const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) return false;
  const bytes = Buffer.from(match[2], "base64");
  if (bytes.length > 128 * 1024 || bytes.length < 12) return false;
  return match[1] === "jpeg" ? bytes.subarray(0,3).equals(Buffer.from([255,216,255])) : match[1] === "png" ? bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) : bytes.toString("ascii",0,4) === "RIFF" && bytes.toString("ascii",8,12) === "WEBP";
}, "Choose a valid JPEG, PNG or WebP photo under 128 KB.").nullable().optional();
