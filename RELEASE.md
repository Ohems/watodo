# Release procedures

This document lists everything that must be done when creating a new release of
Watodo. It is written for both human maintainers and AI agents: follow the
checklist top to bottom and do not skip a step. Releases are cut from the
`main` branch.

Releases use [semantic versioning](https://semver.org) (`MAJOR.MINOR.PATCH`).
The version number lives in the GitHub release tag; the Docker image tags are
derived from it automatically (see step 4).

## Checklist

### 1. Run the full verification suite

From the repository root, on the commit that will be released:

```bash
npm run check:fix     # Biome lint + format (must leave no changes behind)
npm run build         # both workspaces must build
npm run test          # backend + frontend unit tests must pass
```

Optionally also run the E2E suite (`npm run test:all` includes it) if the UI
changed. If the UI changed, regenerate the promotional screenshots before
releasing:

```bash
npm run test:frontend:e2e:screenshots
```

Commit any resulting changes (formatting fixes, regenerated screenshots).

### 2. Bump the version

Set the new version in all of these places (they must match the release tag):

- `package.json` (repository root)
- `backend/package.json`
- `frontend/package.json`
- The Swagger info version in `backend/src/app.ts` (`openapi.info.version`,
  currently hardcoded as `'0.1.0'`)

Commit the bump on `main`.

### 3. Merge to main

The release must be cut from `main`. Pushing to `main` also triggers
`.github/workflows/deploy-docs.yml`, which rebuilds and redeploys the
documentation site to GitHub Pages, so make sure the docs are in the state you
want published.

### 4. Create the GitHub release

- Create a new git tag on the release commit named `vMAJOR.MINOR.PATCH`
  (e.g. `v1.2.3`). The leading `v` is optional and stripped automatically.
- Create a GitHub release from that tag (GitHub UI or `gh release create
  v1.2.3 --title "v1.2.3" --notes "..."`) and write release notes describing
  the user-facing changes since the previous release.
- Publishing the release triggers `.github/workflows/publish-docker.yml`,
  which builds the multi-arch image and pushes it to Docker Hub as
  `ohems/watodo` with the tags `latest`, the full version (`1.2.3`), the
  major.minor (`1.2`) and the major (`1`). This requires the `DOCKER_USERNAME`
  and `DOCKER_PASSWORD` repository secrets to be set.

### 5. Verify the release

- Check that the `Publish Docker image` workflow run for the release
  succeeded.
- Confirm the new tags exist on Docker Hub
  (`https://hub.docker.com/r/ohems/watodo/tags`).
- Confirm the documentation site at <https://ohems.github.io/watodo/> reflects
  the release commit (deployed by the `main` push in step 3).

## Notes

- There is no separate changelog file; the GitHub release notes are the
  changelog. From the second release onwards the notes can be drafted from the
  commit history with `gh release create --generate-notes`, since commit
  messages follow Conventional Commits (see the Commit Messages section in
  [AGENTS.md](AGENTS.md)). The first release uses a short generic text.
- Database migrations are applied automatically on container start
  (`AUTO_MIGRATE=true` by default), so no manual migration step is part of a
  release. If a release needs `AUTO_MIGRATE=false` for some reason, say so in
  the release notes.
