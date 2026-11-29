# Publishing a release

1. On a new branch, run `npm version patch --no-git-tag-version` (or specify the intended version). Open a pull request with the updated manifest and lockfile.
2. Merge the pull request and wait for **Browser examples** to pass on the resulting main commit.
3. Open [Publish to npm](https://github.com/TestPerch/playwright-ladybird/actions/workflows/publish.yml), choose **Run workflow**, select **main**, and enter the committed version. Select **dry_run** for a rehearsal. Leave it clear to publish.

The workflow installs the tarball in a temporary project and runs the Ladybird examples. A live release verifies the tarball’s integrity again and publishes with provenance. npm versions are immutable.

The trusted publisher is configured on npm for the GitHub repository `TestPerch/playwright-ladybird`, workflow `publish.yml`, and environment `npm-production`. The GitHub environment permits deployments from the main branch. npm authenticates the publish job through GitHub’s short-lived identity. [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/)

npm documents a two-day window for a new trust connection’s first successful publish. A dry run does not publish a version. If the connection expires before the next release, a package maintainer can remove the expired entry in npm package settings and register it again immediately before dispatching the workflow.

```sh
npm trust github @testperch/playwright-ladybird --repo TestPerch/playwright-ladybird --file publish.yml --env npm-production --allow-publish
```
