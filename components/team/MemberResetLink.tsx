"use client";
import { useState } from "react";
import { budgetApi } from "@/lib/budget-requests/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
export default function MemberResetLink({
  organizationId,
  userId,
  name,
}: {
  organizationId: string;
  userId: string;
  name: string;
}) {
  const [link, setLink] = useState<{ url: string; expiresAt: string } | null>(
    null,
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [copied, setCopied] = useState(false);
  async function create() {
    if (
      !window.confirm(
        `Create a password recovery link for ${name}? Share it privately with this person only.`,
      )
    )
      return;
    setBusy(true);
    setError("");
    setCopied(false);
    setLink(null);
    try {
      setLink(
        await budgetApi(
          `/api/organizations/${organizationId}/member-reset-links`,
          {
            method: "POST",
            headers: { Origin: window.location.origin },
            body: JSON.stringify({ userId }),
          },
        ),
      );
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2">
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={() => void create()}
      >
        {busy ? "Creating…" : "Password reset link"}
      </Button>
      {link && (
        <div className="max-w-md space-y-2">
          <p className="text-xs text-muted-foreground">
            Private link for {name}. Expires{" "}
            {new Date(link.expiresAt).toLocaleTimeString()}. Works once. No
            email is sent.
          </p>
          <Input
            aria-label={`Password reset link for ${name}`}
            readOnly
            value={link.url}
            onFocus={(event) => event.target.select()}
          />
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(link.url);
                  setCopied(true);
                } catch {
                  setError("Select and copy the link above.");
                }
              }}
            >
              {copied ? "Copied" : "Copy link"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setLink(null)}>
              Hide link
            </Button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
