import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import type { NextRequest } from "next/server";

async function handleAuth(
  request: NextRequest,
  context: { params: Promise<{ nextauth: string[] }> },
) {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const secret = process.env.NEXTAUTH_SECRET?.trim();
  const origin = process.env.NEXTAUTH_URL?.trim();

  // Guests can use the whole recorder without a configured identity provider.
  if (!clientId || !clientSecret || !secret || !origin) {
    const { nextauth } = await context.params;
    const checkingSession =
      request.method === "GET" && nextauth[0] === "session";
    return Response.json(
      { disabled: true },
      {
        status: checkingSession ? 200 : 404,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }

  return NextAuth(request, context, {
    secret,
    providers: [Google({ clientId, clientSecret })],
    session: { strategy: "jwt", maxAge: 30 * 24 * 60 * 60 },
    pages: { signIn: "/", signOut: "/", error: "/" },
    callbacks: {
      // No dashboard or other post-login destination.
      redirect: ({ baseUrl }) => new URL("/", baseUrl).href,
    },
  });
}

export { handleAuth as GET, handleAuth as POST };
