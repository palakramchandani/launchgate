// For providers that only accept HTTPS redirect addresses: hands the sign-in back to the
// developer's own machine for scripts/oauth-attempt.ts. The destination is fixed, and the
// code is useless without the client secret, which never leaves that machine.
export function GET(request: Request) {
  return Response.redirect(`http://localhost:3000/callback${new URL(request.url).search}`, 302);
}
