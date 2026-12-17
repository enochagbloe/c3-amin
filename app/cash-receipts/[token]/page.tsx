import { receiptView } from "@/lib/cash-flow/external-receipts";
import ExternalReceiptConfirmation from "@/components/cash-flow/ExternalReceiptConfirmation";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Confirm cash receipt",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};
export default async function Page({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  let details;
  try {
    details = await receiptView(token);
  } catch {
    return (
      <main className="mx-auto max-w-xl space-y-4 px-6 py-16">
        <h1 className="text-2xl font-semibold">
          Confirmation link unavailable
        </h1>
        <p>
          This link may be invalid or expired. Ask the cash officer for another
          confirmation email.
        </p>
      </main>
    );
  }
  return (
    <ExternalReceiptConfirmation
      token={token}
      details={{ ...details, amount: String(details.amount) }}
    />
  );
}
