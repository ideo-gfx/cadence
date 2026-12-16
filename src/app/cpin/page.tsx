import { redirect } from "next/navigation";
import { isUnlocked } from "@/lib/cpin";
import { createClient, getProfile, homeFor } from "@/lib/supabase/server";
import { CpinFrame } from "./Frame";
import { CreateForm, UnlockForm } from "./forms";

// Creating a CPIN the first time, and entering it each time the app opens.
export default async function CpinPage() {
  const profile = await getProfile();
  if (!profile) redirect("/");
  if (profile.must_change_password) redirect("/welcome");
  if (await isUnlocked(profile.id)) redirect(homeFor[profile.role]);

  const supabase = await createClient();
  const { data: has } = await supabase.rpc("has_cpin");
  const firstName = (profile.full_name || "").split(" ")[0];
  return (
    <CpinFrame
      title={has ? `Welcome back${firstName ? `, ${firstName}` : ""}` : "Create your CPIN"}
      intro={
        has
          ? "Enter your CPIN to open Cadence."
          : "Your Cadence PIN keeps your work safe on this device. You'll enter it each time you open Cadence."
      }
    >
      {has ? <UnlockForm /> : <CreateForm />}
    </CpinFrame>
  );
}
