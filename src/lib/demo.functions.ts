import { createServerFn } from "@tanstack/react-start";
import { DEMO_ACCOUNTS, DEMO_ROLES, expectedRole, topRole, type DemoRole } from "./haf";

// Demo sign-in for presentations. Runs on the server with the service role, which never reaches
// the browser. It only creates or reuses the fixed dummy accounts in DEMO_ACCOUNTS; roles still come
// from the grant_howard_roles trigger, and the browser finishes sign-in with verifyOtp(token_hash).
export const demoSignIn = createServerFn({ method: "POST" })
  .validator((role: unknown): DemoRole => {
    if (!DEMO_ROLES.includes(role as DemoRole)) throw new Error("Unknown demo account.");
    return role as DemoRole;
  })
  .handler(async ({ data: role }) => {
    const { supabaseAdmin: admin } = await import("@/integrations/supabase/client.server");
    const acct = DEMO_ACCOUNTS[role];
    const want = expectedRole(acct.email, acct.data);
    const roleOf = async (userId: string) => topRole(((await admin.from("user_roles").select("role").eq("user_id", userId)).data ?? []).map((r) => r.role));

    // Reuse the account if the trigger already gave it the right role. Anything else (for example an
    // unconfirmed copy someone started through the email form with other metadata) is replaced.
    const { data: prof } = await admin.from("profiles").select("user_id").eq("email", acct.email).maybeSingle();
    let ready = !!prof && (await roleOf(prof.user_id)) === want;
    if (prof && !ready) {
      const { error } = await admin.auth.admin.deleteUser(prof.user_id);
      if (error) throw new Error("Couldn't reset the demo account.");
    }
    if (!ready) {
      const { data, error } = await admin.auth.admin.createUser({ email: acct.email, email_confirm: true, user_metadata: acct.data });
      if (error || !data.user) throw new Error("Couldn't create the demo account.");
      ready = (await roleOf(data.user.id)) === want;
      if (!ready) throw new Error("The demo account didn't get its Howard role.");
    }

    // No email is sent: generateLink only returns the token, and the browser exchanges it for a session.
    const { data: link, error } = await admin.auth.admin.generateLink({ type: "magiclink", email: acct.email });
    const tokenHash = link?.properties?.hashed_token;
    if (error || !tokenHash) throw new Error("Couldn't start the demo sign-in.");
    return { email: acct.email, tokenHash };
  });
