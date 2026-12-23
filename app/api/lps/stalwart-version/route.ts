import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { MAX_ACCOUNT_SLOTS } from '@/lib/account-utils';
import { decryptSession } from '@/lib/auth/crypto';
import { sessionCookieName } from '@/lib/auth/session-cookie';
import { readCurrentStalwartAuthContext, rememberedSessionPastMaxAge } from '@/lib/stalwart/auth-context';
import { readStalwartVersion } from '@/lps/stalwart-version';

export const dynamic = 'force-dynamic';

// The same test as /api/plugin-approval-status: a live context or a remembered session in any slot.
async function signedIn(): Promise<boolean> {
  const cookieStore = await cookies();

  for (let slot = 0; slot < MAX_ACCOUNT_SLOTS; slot++) {
    const context = await readCurrentStalwartAuthContext(cookieStore, slot);
    if (context?.username) return true;

    const token = cookieStore.get(sessionCookieName(slot))?.value;
    const session = token ? decryptSession(token) : null;
    if (session?.username && !(await rememberedSessionPastMaxAge(session))) return true;
  }

  return false;
}

/**
 * GET /api/lps/stalwart-version: `{ version }` for Settings > About, null
 * when it is not known. Signed-in users only: a version number tells an
 * outsider which published vulnerabilities to try.
 */
export async function GET() {
  const headers = { 'Cache-Control': 'no-store' };

  try {
    if (!(await signedIn())) return NextResponse.json({ error: 'unauthenticated' }, { status: 401, headers });

    return NextResponse.json({ version: await readStalwartVersion() }, { headers });
  } catch {
    return NextResponse.json({ version: null }, { headers });
  }
}
