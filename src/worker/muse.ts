/** How Muse, which people set up by message, connects this server. */
export const musePrompt = (origin: string): string => `Connect my own server for Finland's electricity prices. It's at ${origin}. Follow ${origin}/muse.md for the setup.`;

export const museGuide = (origin: string): string => `# Connect this server in Muse

This file is for Muse. The user gave you only their server's address. Read this and do the rest.

## Connect it

Use the custom-connector setup. Save it as \`custom.electricity\`. Copy each address exactly:

- MCP endpoint and resource: \`${origin}/mcp\` (Streamable HTTP)
- \`authorization_url\`: \`${origin}/authorize\`
- \`registration_url\`: \`${origin}/register\`, never \`/token\`
- Token: \`${origin}/token\`, for exchanging the code after sign-in and for refreshing access later, never for registering
- \`redirect_uri\`: Muse's own callback
- \`issuer_domain\`, \`domains\` and API host: \`${new URL(origin).host}\`
- Auth: OAuth 2.0 authorization code + PKCE, dynamic client registration
- Token endpoint auth method: \`none\` (no client secret)
- Scopes: none

Then give the user the sign-in link. They enter the PIN of their server on its own page. Never ask for it in the chat.

## Use it

Ask the server for its tools: this file doesn't name them, because updates add and change them. Each tool's description and annotations say what it does and whether it only reads.

They only read public prices, and nothing can change.

Ask the user once whether their contract follows the exchange price (pörssisähkö), and which devices they could run at another time, with their power and how long they take. Remember it: the server keeps none of it. With a fixed price, waiting saves nothing.

## Be proactive

These tools only read, so use them on your own initiative, without asking first. Bring up what matters without waiting to be asked: a dear evening tomorrow, hours below zero, a cheap night for the car. Offer a routine. Prices don't change once they're out, and tomorrow's come once a day at about 14:00 Finnish time, so one look after 14:30 has all that's new for the day.

Say that the prices are in cents per kWh with VAT, and that the seller's margin, transfer and electricity tax come on top. "Not out yet" and "not known" never mean that there's no price: pass on when to ask again. 0 and prices below zero are real.

When the server asks to sign in again, tell the user once, and pause the routine until that's done.

## Check

Look up today's prices, and tell the user in a sentence or two when electricity is cheap and when it's dear. Then offer the routine: a look every day after 14:30, and a word when tomorrow is unusual.
`;
