import { describe, expect, it } from "vitest";
import {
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
} from "./index";

const config: Config = {
  apiUrl: "https://artifacthub.io/api/v1",
  limit: 50,
};

const prometheus: ArtifactHubPackage = {
  package_id: "pkg-123",
  name: "kube-prometheus-stack",
  normalized_name: "kube-prometheus-stack",
  category: 4,
  stars: 1206,
  official: true,
  cncf: true,
  description: "Prometheus operator chart",
  version: "86.1.0",
  app_version: "v0.91.0",
  license: "Apache-2.0",
  deprecated: false,
  has_values_schema: false,
  signed: true,
  signatures: ["prov"],
  security_report_summary: { low: 5, medium: 39, high: 82, critical: 3, unknown: 0 },
  all_containers_images_whitelisted: false,
  production_organizations_count: 29,
  ts: 1780075359,
  repository: {
    url: "https://prometheus-community.github.io/helm-charts",
    cncf: true,
    kind: 0,
    name: "prometheus-community",
    official: false,
    display_name: "prometheus-community",
    repository_id: "repo-123",
    organization_name: "prometheus",
    verified_publisher: true,
    organization_display_name: "Prometheus",
  },
  keywords: ["prometheus", "monitoring"],
  links: [{ name: "source" }],
  maintainers: [{ name: "maintainer" }],
  readme: "README content",
};

const certManager: ArtifactHubPackage = {
  ...prometheus,
  package_id: "pkg-456",
  name: "cert-manager",
  normalized_name: "cert-manager",
  description: "A Helm chart for cert-manager",
  version: "1.20.2",
  app_version: "v1.20.2",
  official: true,
  cncf: true,
  has_values_schema: true,
  security_report_summary: { low: 0, medium: 3, high: 24, critical: 0, unknown: 0 },
  repository: { ...prometheus.repository, name: "cert-manager", organization_name: "cert-manager", organization_display_name: "cert-manager" },
};

describe("Artifact Hub package helpers", () => {
  it("maps package kinds and builds paths", () => {
    expect(kindId("helm")).toBe(0);
    expect(kindId("container")).toBe(12);
    expect(kindId("15")).toBe(15);
    expect(kindName(0)).toBe("helm");
    expect(kindName(99)).toBe("kind-99");
    expect(parsePackageRef("helm/prometheus-community/kube-prometheus-stack")).toEqual({ kind: "helm", repository: "prometheus-community", name: "kube-prometheus-stack", ref: "helm/prometheus-community/kube-prometheus-stack" });
    expect(packagePath(parsePackageRef("helm/prometheus-community/kube-prometheus-stack"))).toBe("/packages/helm/prometheus-community/kube-prometheus-stack");
    expect(packageSubjectId("helm/prometheus-community/kube-prometheus-stack")).toBe("artifacthub.package:helm/prometheus-community/kube-prometheus-stack");
    expect(parsePackageSubjectId("artifacthub.package:helm/cert-manager/cert-manager")).toEqual({ kind: "helm", repository: "cert-manager", name: "cert-manager", ref: "helm/cert-manager/cert-manager" });
  });

  it("builds search paths", () => {
    expect(searchPath({ ...config, limit: 3 })).toBe("/packages/search?limit=3&offset=0&facets=false");
    expect(searchPath({ ...config, query: "cert-manager", kind: 0, limit: 5 })).toBe("/packages/search?limit=5&offset=0&facets=false&ts_query_web=cert-manager&kind=0");
  });

  it("maps packages to subjects", () => {
    const subject = subjectFromPackage(config, prometheus, "2026-05-30T21:30:00.000Z");
    expect(packageRef(prometheus).ref).toBe("helm/prometheus-community/kube-prometheus-stack");
    expect(subject.id).toBe("artifacthub.package:helm/prometheus-community/kube-prometheus-stack");
    expect(subject.kind).toBe("artifacthub.package");
    expect(subject.title).toBe("helm prometheus-community/kube-prometheus-stack");
    expect(subject.status).toBe("done");
    expect(subject.native_status).toBe("critical-findings");
    expect(subject.priority).toBe(1);
    expect(subject.assignee).toBe("Prometheus");
    expect(subject.created_at).toBe("2026-05-29T17:22:39.000Z");
    expect(subject.url).toBe("https://artifacthub.io/packages/helm/prometheus-community/kube-prometheus-stack");
    expect(subject.custom?.version).toBe("86.1.0");
    expect(subject.custom?.security_report_summary).toEqual({ low: 5, medium: 39, high: 82, critical: 3, unknown: 0 });
  });

  it("formats status, labels, and text", () => {
    expect(toIsoFromSeconds(1780075359)).toBe("2026-05-29T17:22:39.000Z");
    expect(securityCount(prometheus, "critical")).toBe(3);
    expect(nativeStatus(certManager)).toBe("high-findings");
    expect(nativeStatus({ ...certManager, security_report_summary: {}, official: true })).toBe("official");
    expect(nativeStatus({ ...certManager, security_report_summary: {}, official: false, repository: { ...certManager.repository, verified_publisher: true } })).toBe("verified-publisher");
    expect(statusFromPackage({ ...prometheus, deprecated: true })).toBe("cancelled");
    expect(priorityFromPackage(certManager)).toBe(2);
    expect(descriptionFromPackage(prometheus)).toBe("Prometheus operator chart");
    expect(artifactHubUrl(prometheus)).toBe("https://artifacthub.io/packages/helm/prometheus-community/kube-prometheus-stack");
    expect(labelsFromPackage(certManager)).toContain("has-values-schema");
    expect(labelsFromPackage(prometheus)).toContain("security:critical");
  });

  it("filters packages", () => {
    expect(matchesConfiguredFilters({ ...config, query: "prometheus" }, prometheus)).toBe(true);
    expect(matchesConfiguredFilters({ ...config, query: "does-not-match" }, prometheus)).toBe(false);
    expect(matchesConfiguredFilters({ ...config, kind: 0 }, prometheus)).toBe(true);
    expect(matchesConfiguredFilters({ ...config, kind: 12 }, prometheus)).toBe(false);
    expect(matchesFilters(config, prometheus, { labels_all: ["artifacthub", "security:critical"] })).toBe(true);
    expect(matchesFilters(config, prometheus, { status: ["ready"] })).toBe(false);
  });

  it("compacts large fields", () => {
    expect(truncate("abcdef", 4)).toBe("a...");
    const raw = compactRawPackage({ ...prometheus, readme: "a".repeat(1200), containers_images: Array.from({ length: 30 }, (_value, index) => ({ image: index })) });
    expect(String(raw.readme)).toHaveLength(1000);
    expect(Array.isArray(raw.containers_images)).toBe(true);
    expect((raw.containers_images as unknown[])).toHaveLength(25);
    expect(raw.data).toBeUndefined();
  });
});
