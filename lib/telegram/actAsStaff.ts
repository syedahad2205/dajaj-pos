import { getAdminAuth } from "@/lib/firebaseAdmin";
import { getFinanceUserFirestoreClient } from "@/lib/mobileFinanceAuth";
import type { Firestore } from "firebase/firestore";

/**
 * Gives the Telegram bot a Firestore client signed in AS the linked staff
 * member, so every read/write goes through the same Firestore rules,
 * services and audit log ("closed by …") as when that person uses the
 * website or the app. The bot never writes finance data with Admin powers.
 *
 * How: the Admin SDK mints a custom token for the uid, Firebase Auth's REST
 * endpoint swaps it for a normal ID token, and the existing
 * getFinanceUserFirestoreClient() (used by every mobile route) builds the
 * client from it. Always call cleanup() in a finally block.
 */
export async function firestoreAsStaff(uid: string): Promise<{ firestore: Firestore; cleanup: () => Promise<void> }> {
  const customToken = await getAdminAuth().createCustomToken(uid, { via: "telegram" });
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  if (!apiKey) throw new Error("NEXT_PUBLIC_FIREBASE_API_KEY is not set.");
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${apiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: customToken, returnSecureToken: true }),
  });
  const json = (await res.json().catch(() => ({}))) as { idToken?: string; error?: { message?: string } };
  if (!json.idToken) throw new Error(`Could not sign in as the linked staff member (${json.error?.message ?? res.status}).`);
  return getFinanceUserFirestoreClient(json.idToken);
}
