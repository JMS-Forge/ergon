// Starts the fake Graph and prints its base URL, for trying the app by hand without an account:
//   ERGON_CLIENT_ID=dev ERGON_AUTH_BASE=<url>/oauth2/v2.0 ERGON_GRAPH_BASE=<url>/v1.0 npx electron .
import { startFakeGraph } from "./fake-graph.ts";

const fake = await startFakeGraph(Number(process.argv[2] ?? 0));
console.log(fake.url);
