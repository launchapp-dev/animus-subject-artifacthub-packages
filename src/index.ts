import { definePlugin, PluginKind, type Subject, type SubjectBackend, type SubjectListParams, type SubjectStatus } from "@launchapp-dev/animus-plugin-sdk";

const NAME = "animus-subject-artifacthub-packages";
const VERSION = "0.1.0";
const SUBJECT_KIND = "artifacthub.package";
const DEFAULT_API_URL = "https://artifacthub.io/api/v1";

const KIND_TO_ID: Record<string, number> = {
  helm: 0,
  falco: 1,
  opa: 2,
  olm: 3,
  tbaction: 4,
  krew: 5,
  "helm-plugin": 6,
  "tekton-task": 7,
  "keda-scaler": 8,
  coredns: 9,
  keptn: 10,
  "tekton-pipeline": 11,
  container: 12,
  kubewarden: 13,
  gatekeeper: 14,
  kyverno: 15,
  "knative-client-plugin": 16,
  backstage: 17,
  "argo-template": 18,
  kubearmor: 19,
  kcl: 20,
  headlamp: 21,
  "inspektor-gadget": 22,
  "tekton-stepaction": 23,
  meshery: 24,
  opencost: 25,
  radius: 26,
  bootc: 27,
  kagent: 28,
};

const ID_TO_KIND = Object.fromEntries(Object.entries(KIND_TO_ID).map(([name, id]) => [id, name])) as Record<number, string>;

interface Config {
  apiUrl: string;
  query?: string;
  kind?: number;
  limit: number;
}

interface ArtifactHubRepository {
  url?: string;
  kind?: number;
  name?: string;
  display_name?: string;
  repository_id?: string;
  official?: boolean;
  cncf?: boolean;
  scanner_disabled?: boolean;
  organization_name?: string;
  organization_display_name?: string;
  verified_publisher?: boolean;
  [key: string]: unknown;
}

interface ArtifactHubSecuritySummary {
  low?: number;
  medium?: number;
  high?: number;
  critical?: number;
  unknown?: number;
  [key: string]: unknown;
}

interface ArtifactHubPackage {
  package_id?: string;
  name?: string;
  normalized_name?: string;
  category?: number;
  logo_image_id?: string;
  stars?: number;
  official?: boolean;
  cncf?: boolean;
  description?: string;
  version?: string;
  app_version?: string;
  license?: string;
  deprecated?: boolean;
  has_values_schema?: boolean;
  signed?: boolean;
  signatures?: string[];
  security_report_summary?: ArtifactHubSecuritySummary;
  all_containers_images_whitelisted?: boolean;
  production_organizations_count?: number;
  ts?: number;
  repository?: ArtifactHubRepository;
  contains_security_updates?: boolean;
  prerelease?: boolean;
  keywords?: string[];
  links?: Array<Record<string, unknown>>;
  maintainers?: Array<Record<string, unknown>>;
  stats?: Record<string, unknown>;
  digest?: string;
  content_url?: string;
  home_url?: string;
  readme?: string;
  containers_images?: unknown[];
  data?: unknown;
  [key: string]: unknown;
}

interface PackageRef {
  kind: string;
  repository: string;
  name: string;
  ref: string;
}

interface SearchResult {
  packages?: ArtifactHubPackage[];
}

function optionalEnv(name: string): string | undefined {
  const raw = process.env[name]?.trim();
  return raw === "" ? undefined : raw;
}

function normalizeBaseUrl(raw: string | undefined, fallback: string): string {
  return (raw ?? fallback).replace(/\/+$/, "");
}

function readPositiveInt(raw: string | undefined, fallback: number, max: number): number {
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < 1) return fallback;
  return Math.min(value, max);
}

function kindId(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim().toLowerCase();
  const numeric = Number.parseInt(trimmed, 10);
  if (Number.isFinite(numeric) && String(numeric) === trimmed) return numeric;
  return KIND_TO_ID[trimmed];
}

function kindName(raw: number | undefined): string {
  if (raw === undefined || raw === null) return "helm";
  return ID_TO_KIND[raw] ?? `kind-${raw}`;
}

function readConfig(): Config {
  return {
    apiUrl: normalizeBaseUrl(optionalEnv("ARTIFACTHUB_API_URL"), DEFAULT_API_URL),
    query: optionalEnv("ARTIFACTHUB_QUERY"),
    kind: kindId(optionalEnv("ARTIFACTHUB_KIND")),
    limit: readPositiveInt(optionalEnv("ARTIFACTHUB_LIMIT"), 50, 100),
  };
}

function encodePathSegment(value: string): string {
  return encodeURIComponent(value);
}

function parsePackageRef(ref: string): PackageRef {
  const parts = ref.split("/").map((part) => part.trim()).filter(Boolean);
  if (parts.length !== 3) throw new Error("Artifact Hub package ref must be kind/repository/package");
  const [kind, repository, name] = parts;
  if (!kind || !repository || !name) throw new Error("Artifact Hub package ref must be kind/repository/package");
  return { kind, repository, name, ref: `${kind}/${repository}/${name}` };
}

function packageRef(pkg: ArtifactHubPackage): PackageRef {
  const repository = pkg.repository?.name?.trim();
  const name = pkg.normalized_name?.trim() || pkg.name?.trim();
  if (!repository || !name) throw new Error("Artifact Hub package is missing repository or name");
  const kind = kindName(pkg.repository?.kind);
  return { kind, repository, name, ref: `${kind}/${repository}/${name}` };
}

function packagePath(ref: PackageRef): string {
  return `/packages/${encodePathSegment(ref.kind)}/${encodePathSegment(ref.repository)}/${encodePathSegment(ref.name)}`;
}

function packageSubjectId(refOrPackage: PackageRef | ArtifactHubPackage | string): string {
  const ref = typeof refOrPackage === "string" ? parsePackageRef(refOrPackage) : "ref" in refOrPackage ? refOrPackage : packageRef(refOrPackage);
  return `${SUBJECT_KIND}:${ref.ref}`;
}

function parsePackageSubjectId(id: string): PackageRef {
  const raw = id.startsWith(`${SUBJECT_KIND}:`) ? id.slice(`${SUBJECT_KIND}:`.length) : id;
  return parsePackageRef(raw);
}

function searchPath(config: Config, offset = 0): string {
  const params = new URLSearchParams();
  params.set("limit", String(config.limit));
  params.set("offset", String(offset));
  params.set("facets", "false");
  if (config.query) params.set("ts_query_web", config.query);
  if (config.kind !== undefined) params.append("kind", String(config.kind));
  return `/packages/search?${params.toString()}`;
}

function toIsoFromSeconds(value: number | null | undefined): string | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return new Date(value * 1000).toISOString();
}

function normalized(value: string | number | undefined | null, maxLength = 64): string | undefined {
  const trimmed = value === undefined || value === null ? undefined : String(value).trim();
  if (!trimmed) return undefined;
  const slug = trimmed.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return slug.slice(0, maxLength).replace(/-+$/g, "") || undefined;
}

function truncate(value: string | undefined, maxLength: number): string | undefined {
  if (!value) return undefined;
  return value.length <= maxLength ? value : `${value.slice(0, Math.max(0, maxLength - 3))}...`;
}

function securityCount(pkg: ArtifactHubPackage, key: "critical" | "high" | "medium" | "low" | "unknown"): number {
  const value = pkg.security_report_summary?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function nativeStatus(pkg: ArtifactHubPackage): string {
  if (pkg.deprecated) return "deprecated";
  if (securityCount(pkg, "critical") > 0) return "critical-findings";
  if (securityCount(pkg, "high") > 0) return "high-findings";
  if (pkg.official) return "official";
  if (pkg.repository?.verified_publisher) return "verified-publisher";
  if (pkg.signed) return "signed";
  return "listed";
}

function statusFromPackage(pkg: ArtifactHubPackage): SubjectStatus {
  return pkg.deprecated ? "cancelled" : "done";
}

function priorityFromPackage(pkg: ArtifactHubPackage): number {
  if (pkg.deprecated) return 1;
  if (securityCount(pkg, "critical") > 0) return 1;
  if (securityCount(pkg, "high") > 0) return 2;
  if (pkg.official || pkg.repository?.verified_publisher) return 4;
  return 3;
}

function artifactHubUrl(pkg: ArtifactHubPackage | PackageRef): string {
  const ref = "ref" in pkg ? pkg : packageRef(pkg);
  return `https://artifacthub.io/packages/${ref.kind}/${ref.repository}/${ref.name}`;
}

function labelsFromPackage(pkg: ArtifactHubPackage): string[] {
  const ref = packageRef(pkg);
  const labels = new Set<string>(["artifacthub", "package", ref.kind, `repo:${normalized(ref.repository) ?? ref.repository}`, `package:${normalized(ref.name) ?? ref.name}`, nativeStatus(pkg)]);
  if (pkg.official) labels.add("official");
  if (pkg.cncf || pkg.repository?.cncf) labels.add("cncf");
  if (pkg.signed) labels.add("signed");
  if (pkg.deprecated) labels.add("deprecated");
  if (pkg.has_values_schema) labels.add("has-values-schema");
  if (pkg.repository?.verified_publisher) labels.add("verified-publisher");
  if (pkg.license) labels.add(`license:${pkg.license}`);
  if (securityCount(pkg, "critical") > 0) labels.add("security:critical");
  if (securityCount(pkg, "high") > 0) labels.add("security:high");
  for (const keyword of pkg.keywords ?? []) labels.add(keyword);
  return [...labels];
}

function descriptionFromPackage(pkg: ArtifactHubPackage): string {
  const ref = packageRef(pkg);
  return pkg.description ?? `Artifact Hub ${ref.kind} package ${ref.repository}/${ref.name}`;
}

function compactRawPackage(pkg: ArtifactHubPackage): Record<string, unknown> {
  return {
    ...pkg,
    readme: truncate(pkg.readme, 1000),
    containers_images: pkg.containers_images?.slice(0, 25),
    data: undefined,
  };
}

function subjectFromPackage(_config: Config, pkg: ArtifactHubPackage, fetchedAt = new Date().toISOString()): Subject {
  const ref = packageRef(pkg);
  const timestamp = toIsoFromSeconds(pkg.ts) ?? fetchedAt;
  return {
    id: packageSubjectId(ref),
    kind: SUBJECT_KIND,
    title: `${ref.kind} ${ref.repository}/${ref.name}`,
    description: descriptionFromPackage(pkg),
    status: statusFromPackage(pkg),
    created_at: timestamp,
    updated_at: timestamp,
    labels: labelsFromPackage(pkg),
    assignee: pkg.repository?.organization_display_name ?? pkg.repository?.organization_name ?? pkg.repository?.name,
    url: artifactHubUrl(ref),
    native_status: nativeStatus(pkg),
    priority: priorityFromPackage(pkg),
    custom: {
      package_ref: ref.ref,
      package_id: pkg.package_id,
      kind: ref.kind,
      repository_name: ref.repository,
      package_name: ref.name,
      normalized_name: pkg.normalized_name,
      category: pkg.category,
      version: pkg.version,
      app_version: pkg.app_version,
      stars: pkg.stars,
      official: Boolean(pkg.official),
      cncf: Boolean(pkg.cncf || pkg.repository?.cncf),
      deprecated: Boolean(pkg.deprecated),
      signed: Boolean(pkg.signed),
      signatures: pkg.signatures ?? [],
      has_values_schema: Boolean(pkg.has_values_schema),
      contains_security_updates: Boolean(pkg.contains_security_updates),
      all_containers_images_whitelisted: pkg.all_containers_images_whitelisted,
      production_organizations_count: pkg.production_organizations_count,
      license: pkg.license,
      digest: pkg.digest,
      content_url: pkg.content_url,
      home_url: pkg.home_url,
      repository: pkg.repository,
      keywords: pkg.keywords ?? [],
      links: pkg.links ?? [],
      maintainers: pkg.maintainers ?? [],
      stats: pkg.stats,
      security_report_summary: pkg.security_report_summary,
      readme_length: pkg.readme?.length,
      readme_preview: truncate(pkg.readme, 2000),
      containers_images_count: pkg.containers_images?.length,
      containers_images_preview: pkg.containers_images?.slice(0, 25) ?? [],
      raw: compactRawPackage(pkg),
    },
  };
}

function matchesConfiguredFilters(config: Config, pkg: ArtifactHubPackage): boolean {
  if (config.kind !== undefined && pkg.repository?.kind !== config.kind) return false;
  if (!config.query) return true;
  const ref = packageRef(pkg);
  const needle = config.query.toLowerCase();
  const haystack = [
    ref.ref,
    pkg.name,
    pkg.normalized_name,
    pkg.description,
    pkg.version,
    pkg.app_version,
    pkg.license,
    pkg.repository?.organization_name,
    pkg.repository?.organization_display_name,
    nativeStatus(pkg),
    ...(pkg.keywords ?? []),
  ].join(" ").toLowerCase();
  return haystack.includes(needle);
}

function matchesFilters(config: Config, pkg: ArtifactHubPackage, params: SubjectListParams): boolean {
  if (!matchesConfiguredFilters(config, pkg)) return false;
  const subject = subjectFromPackage(config, pkg);
  if (params.status && params.status.length > 0 && !params.status.includes(subject.status)) return false;
  if (params.assignee && params.assignee.length > 0 && (!subject.assignee || !params.assignee.includes(subject.assignee))) return false;
  const labels = new Set(subject.labels ?? []);
  if (params.labels_all && !params.labels_all.every((label) => labels.has(label))) return false;
  if (params.labels_any && params.labels_any.length > 0 && !params.labels_any.some((label) => labels.has(label))) return false;
  if (params.updated_since && new Date(subject.updated_at) < new Date(params.updated_since)) return false;
  return true;
}

class ArtifactHubPackagesClient {
  constructor(private readonly config: Config) {}

  async requestJson<T>(path: string): Promise<T> {
    const headers = new Headers();
    headers.set("Accept", "application/json");
    headers.set("User-Agent", `${NAME}/${VERSION} (https://github.com/launchapp-dev/${NAME})`);
    const response = await fetch(`${this.config.apiUrl}${path}`, { headers });
    const text = await response.text();
    if (!response.ok) throw new Error(`Artifact Hub ${response.status} ${response.statusText}: ${text.slice(0, 500)}`);
    return JSON.parse(text) as T;
  }

  async list(): Promise<ArtifactHubPackage[]> {
    const result = await this.requestJson<SearchResult>(searchPath(this.config));
    return (result.packages ?? []).filter((pkg) => matchesConfiguredFilters(this.config, pkg)).slice(0, this.config.limit);
  }

  async get(ref: PackageRef): Promise<ArtifactHubPackage> {
    return this.requestJson<ArtifactHubPackage>(packagePath(ref));
  }
}

function buildBackend(): SubjectBackend {
  let cached: { client: ArtifactHubPackagesClient; config: Config } | null = null;
  const runtime = (): { client: ArtifactHubPackagesClient; config: Config } => {
    if (!cached) {
      const config = readConfig();
      cached = { client: new ArtifactHubPackagesClient(config), config };
    }
    return cached;
  };
  return {
    async list(params) {
      const { client, config } = runtime();
      const packages = await client.list();
      return {
        subjects: packages.filter((pkg) => matchesFilters(config, pkg, params)).map((pkg) => subjectFromPackage(config, pkg)),
        next_cursor: null,
        fetched_at: new Date().toISOString(),
      };
    },
    async get(params) {
      const { client, config } = runtime();
      return subjectFromPackage(config, await client.get(parsePackageSubjectId(params.id)));
    },
    schema() {
      return {
        kinds: [SUBJECT_KIND],
        status_values: ["ready", "in-progress", "blocked", "done", "cancelled"],
        supports_watch: false,
        supports_create: false,
        supports_pagination: false,
        native_status_values: ["listed", "official", "verified-publisher", "signed", "high-findings", "critical-findings", "deprecated"],
        status_dispatch_hints: [
          { native_status: "listed", status: "done" },
          { native_status: "official", status: "done" },
          { native_status: "verified-publisher", status: "done" },
          { native_status: "signed", status: "done" },
          { native_status: "high-findings", status: "done" },
          { native_status: "critical-findings", status: "done" },
          { native_status: "deprecated", status: "cancelled" },
        ],
        custom_fields: [
          "package_ref",
          "package_id",
          "kind",
          "repository_name",
          "package_name",
          "normalized_name",
          "category",
          "version",
          "app_version",
          "stars",
          "official",
          "cncf",
          "deprecated",
          "signed",
          "signatures",
          "has_values_schema",
          "contains_security_updates",
          "all_containers_images_whitelisted",
          "production_organizations_count",
          "license",
          "digest",
          "content_url",
          "home_url",
          "repository",
          "keywords",
          "links",
          "maintainers",
          "stats",
          "security_report_summary",
          "readme_length",
          "readme_preview",
          "containers_images_count",
          "containers_images_preview",
          "raw",
        ],
      };
    },
    async health() {
      try {
        const { client } = runtime();
        await client.list();
        return { status: "healthy", uptime_ms: null, memory_usage_bytes: null, last_error: null };
      } catch (err) {
        return { status: "unhealthy", uptime_ms: null, memory_usage_bytes: null, last_error: String(err) };
      }
    },
  };
}

export {
  ArtifactHubPackagesClient,
  artifactHubUrl,
  compactRawPackage,
  descriptionFromPackage,
  kindId,
  kindName,
  labelsFromPackage,
  matchesConfiguredFilters,
  matchesFilters,
  nativeStatus,
  packagePath,
  packageRef,
  packageSubjectId,
  parsePackageRef,
  parsePackageSubjectId,
  priorityFromPackage,
  searchPath,
  securityCount,
  statusFromPackage,
  subjectFromPackage,
  toIsoFromSeconds,
  truncate,
  type ArtifactHubPackage,
  type Config,
  type PackageRef,
};

const plugin = definePlugin({
  kind: PluginKind.SubjectBackend,
  name: NAME,
  version: VERSION,
  description: "Artifact Hub packages subject backend plugin for Animus",
  subject_kinds: [SUBJECT_KIND],
  env_required: [
    { name: "ARTIFACTHUB_API_URL", description: "Optional Artifact Hub API base URL. Defaults to https://artifacthub.io/api/v1.", required: false },
    { name: "ARTIFACTHUB_QUERY", description: "Optional Artifact Hub search query.", required: false },
    { name: "ARTIFACTHUB_KIND", description: "Optional package kind filter, such as helm, container, kyverno, or a numeric Artifact Hub kind.", required: false },
    { name: "ARTIFACTHUB_LIMIT", description: "Optional maximum package count from 1 to 100. Defaults to 50.", required: false },
  ],
  impl: buildBackend(),
});

function isDirectRun(): boolean {
  const entry = process.argv[1] ?? "";
  return entry.endsWith("index.cjs") || entry.endsWith("index.js") || entry.endsWith(NAME);
}

if (isDirectRun()) {
  plugin.run().catch((err) => {
    process.stderr.write(`[${NAME}] fatal: ${String(err)}\n`);
    process.exit(1);
  });
}
