/** The guides (docs/guide) of the installed version on GitHub; of a build without a release, the current ones. */
export function guideUrl(version: string | undefined): string {
  const ref = version && /^\d+\.\d+\.\d+$/.test(version) ? `v${version}` : 'main';
  return `https://github.com/clusterzx/paperless-ai/blob/${ref}/docs/guide/README.md`;
}

/** The version as shown, with the name of an own build: "4.13.1" or "4.13.1-stapel2". */
export function versionLabel(session: { version: string; build?: string } | null | undefined): string | undefined {
  return session?.build ? `${session.version}-${session.build}` : session?.version;
}
