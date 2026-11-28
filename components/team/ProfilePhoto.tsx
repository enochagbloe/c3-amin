"use client";
import { useRef, useState } from "react";
import UserAvatar from "@/components/shared/UserAvatar";
import { Button } from "@/components/ui/button";
export default function ProfilePhoto({ name, image, onChange, disabled }: { name: string; image: string | null; onChange: (image: string | null) => void; disabled: boolean }) {
  const input = useRef<HTMLInputElement>(null); const [error, setError] = useState(""); const [processing, setProcessing] = useState(false);
  async function choose(file?: File) {
    if (!file) return; setError("");
    if (!["image/jpeg","image/png","image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024) { setError("Choose a JPEG, PNG or WebP photo up to 10 MB."); return; }
    setProcessing(true); const url = URL.createObjectURL(file);
    try { const photo = new Image(); photo.src = url; await photo.decode(); const canvas = document.createElement("canvas"); canvas.width = 192; canvas.height = 192; const context = canvas.getContext("2d"); if (!context) throw new Error(); const side = Math.min(photo.naturalWidth,photo.naturalHeight); if (!side) throw new Error(); context.fillStyle = "#ffffff"; context.fillRect(0,0,192,192); context.drawImage(photo,(photo.naturalWidth-side)/2,(photo.naturalHeight-side)/2,side,side,0,0,192,192); onChange(canvas.toDataURL("image/jpeg",0.85)); }
    catch { setError("This photo could not be opened. Try another image."); }
    finally { URL.revokeObjectURL(url); setProcessing(false); if (input.current) input.current.value = ""; }
  }
  return <div className="space-y-3"><div className="flex flex-wrap items-center gap-4"><UserAvatar name={name} image={image} className="size-16 text-lg" /><div className="space-y-2"><p className="text-sm font-medium">Profile photo</p><div className="flex gap-2"><Button type="button" variant="outline" size="sm" disabled={disabled || processing} onClick={() => input.current?.click()}>{processing ? "Preparing…" : "Upload photo"}</Button>{image && <Button type="button" variant="ghost" size="sm" disabled={disabled || processing} onClick={() => onChange(null)}>Remove photo</Button>}</div></div></div><input ref={input} type="file" accept="image/jpeg,image/png,image/webp" aria-label="Choose profile photo" className="sr-only" disabled={disabled || processing} onChange={event => void choose(event.target.files?.[0])} /><p className="text-xs text-muted-foreground">JPEG, PNG or WebP, up to 10 MB. Photos are cropped to a square. Save your settings to apply.</p>{error && <p role="alert" className="text-sm text-destructive">{error}</p>}</div>;
}
