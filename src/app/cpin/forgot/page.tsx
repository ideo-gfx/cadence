import Link from "next/link";
import { redirect } from "next/navigation";
import { getProfile } from "@/lib/supabase/server";
import { CpinFrame } from "../Frame";
import { ForgotForm } from "../forms";

// Forgot CPIN: sign-in password, then a code emailed to you, then a new CPIN.
export default async function ForgotCpinPage() {
  const profile = await getProfile();
  if (!profile) redirect("/");
  return (
    <CpinFrame title="Reset your CPIN" intro="Confirm it's you with your sign-in password and a code we email you.">
      <ForgotForm />
      <p className="mt-4 text-center text-sm">
        <Link href="/cpin" className="text-brand-fg hover:underline">
          Back
        </Link>
      </p>
    </CpinFrame>
  );
}
