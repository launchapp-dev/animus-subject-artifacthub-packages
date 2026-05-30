# animus-subject-artifacthub-packages

Artifact Hub packages subject backend plugin for Animus.

This plugin queries the public Artifact Hub API and exposes cloud-native packages as `artifacthub.package` subjects. Subjects include package kind, repository, current version, app version, official/CNCF/signed markers, license, security report summary, popularity stats, maintainer and link metadata, and compact README/container previews for detail reads.

## Install

```sh
animus plugin install launchapp-dev/animus-subject-artifacthub-packages
```

## Use

```sh
animus subject list --kind artifacthub.package --limit 5 --json
```

```sh
animus subject get --kind artifacthub.package --id artifacthub.package:helm/cert-manager/cert-manager --json
```

## Configuration

- `ARTIFACTHUB_API_URL`: optional Artifact Hub API base URL. Defaults to `https://artifacthub.io/api/v1`.
- `ARTIFACTHUB_QUERY`: optional Artifact Hub search query.
- `ARTIFACTHUB_KIND`: optional package kind filter, such as `helm`, `container`, `kyverno`, or a numeric Artifact Hub kind.
- `ARTIFACTHUB_LIMIT`: optional maximum package count from 1 to 100. Defaults to 50.

## Source

- Artifact Hub: https://artifacthub.io/
- Artifact Hub API documentation: https://artifacthub.io/docs/api/
- Artifact Hub OpenAPI schema: https://artifacthub.io/docs/api/openapi.yaml
