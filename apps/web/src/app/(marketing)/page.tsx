import { getGoogleAuthConfig } from "@myllabus/config";
import { connection } from "next/server";
import { GoogleSignIn } from "../../features/auth/components/google-sign-in.client.tsx";

export default async function Home() {
  await connection();

  return (
    <main>
      <h1>Myllabus</h1>
      <p>Free courses. Built around you.</p>
      <GoogleSignIn available={Boolean(getGoogleAuthConfig())} />
    </main>
  );
}
