// The Alchemy stack of this site. .github/workflows/alchemy.yml runs it: the stage `prod` on each
// push to master, and the stage `pr-<number>` on each pull request, a Worker of its own that
// `alchemy destroy` deletes when the pull request closes.
//
// The stack name is the repository. Its state is in the Cloudflare account's state store
// (`alchemy-state-store`). A run needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.
import * as Cloudflare from "@alchemy.run/cloudflare";
import { withRunRecord } from "@samebase/alchemy-kit/run-record";
import * as Alchemy from "alchemy";
import * as RemovalPolicy from "alchemy/RemovalPolicy";
import * as Effect from "effect/Effect";

export default Alchemy.Stack(
  "nicu-chiciuc/iterseg",
  {
    providers: Cloudflare.providers(),
    state: withRunRecord(Cloudflare.state()),
  },
  Effect.gen(function* () {
    const { stage } = yield* Alchemy.Stack;
    // At `prod`, the Worker that Workers Builds deployed before this stack, found by its name. The
    // first deploy takes it over only with --adopt, and a destroy never deletes it. Any other stage
    // is a Worker with the name of the stage. The workflow runs `pnpm run build` first; the Worker
    // serves what Vite writes to dist, including the 2014 version at /2014/.
    const site = yield* Cloudflare.Worker("Site", {
      name: stage === "prod" ? "iterseg" : `iterseg-${stage}`,
      domain: stage === "prod" ? "iterseg.tsx.md" : undefined,
      assets: {
        directory: "./dist",
        notFoundHandling: "none",
      },
      compatibility: { date: "2026-08-15" },
    }).pipe(RemovalPolicy.retain(stage === "prod"));

    return { url: site.url };
  }),
);
