#!/usr/bin/env node
// Signs a station release, so stations' updaters will install it.
//
//   node scripts/sign-release.mjs --new-key      once: makes the release key, and prints its public half
//   node scripts/sign-release.mjs <version>      after the release is published and its image is built
//
// The signature covers a short description of the release: its version, the commit it was made from,
// the SHA-256 of the zip attached to it, and the digest of its ready-made image. Each updater has the
// public half of the key built in (RELEASE_PUBLIC_KEY in scripts/updater/updater.sh), and installs an
// update only when the signature checks out, the zip and image match, and the version is newer. So a
// compromised auvyra.org, GitHub account or image registry can't push anything to stations.
//
// The private key is kept on the computer that signs, never in a repository:
// ~/.auvyra/release-signing-key.pem, or AUVYRA_RELEASE_KEY. Keep a backup somewhere offline. Without
// it no new release can be signed, and stations would need a new updater with a new public key.
//
// It uses the GitHub CLI (gh), signed in with access to the repository and its packages.
import { execFileSync } from "node:child_process";
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const KEY_FILE = process.env.AUVYRA_RELEASE_KEY || path.join(homedir(), ".auvyra", "release-signing-key.pem");
const REPO = process.env.AUVYRA_RELEASE_REPO || "SkyBlox-Systems/Auvyra";
const IMAGE = "ghcr.io/skyblox-systems/auvyra";

const gh = (...args) => execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const publicKeyOf = (key) => createPublicKey(key).export({ format: "der", type: "spki" }).toString("base64");

const [first] = process.argv.slice(2);

if (first === "--new-key") {
  if (existsSync(KEY_FILE)) throw new Error(`${KEY_FILE} already exists. Signing with a new key would need every station's updater to change, so it was left alone.`);
  const { privateKey } = generateKeyPairSync("ed25519");
  mkdirSync(path.dirname(KEY_FILE), { recursive: true });
  writeFileSync(KEY_FILE, privateKey.export({ format: "pem", type: "pkcs8" }), { mode: 0o600 });
  chmodSync(KEY_FILE, 0o600);
  console.log(`Made ${KEY_FILE}. Back it up somewhere offline.`);
  console.log(`Its public half, for RELEASE_PUBLIC_KEY in scripts/updater/updater.sh:\n${publicKeyOf(privateKey)}`);
  process.exit(0);
}

const version = first;
if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) throw new Error("Give the version to sign, such as 1.2.0, or --new-key.");
if (!existsSync(KEY_FILE)) throw new Error(`No release key at ${KEY_FILE}. Make one with --new-key, or set AUVYRA_RELEASE_KEY.`);
const privateKey = createPrivateKey(readFileSync(KEY_FILE));

// The updater's built-in key must be this key's public half, or stations would refuse the signature.
const builtIn = /RELEASE_PUBLIC_KEY="([^"]+)"/.exec(readFileSync(path.join(here, "scripts/updater/updater.sh"), "utf8"))?.[1];
if (builtIn !== publicKeyOf(privateKey)) throw new Error("This key isn't the one in scripts/updater/updater.sh, so stations wouldn't accept its signature.");

const tag = `v${version}`;
const work = mkdtempSync(path.join(tmpdir(), "auvyra-sign-"));
try {
  // The zip attached to the release: the same bytes every station downloads through auvyra.org.
  const zipName = `auvyra-${version}.zip`;
  gh("release", "download", tag, "-R", REPO, "-p", zipName, "-D", work);
  const sha256 = createHash("sha256").update(readFileSync(path.join(work, zipName))).digest("hex");

  // The commit the tag points to.
  let ref = JSON.parse(gh("api", `repos/${REPO}/git/ref/tags/${tag}`)).object;
  if (ref.type === "tag") ref = JSON.parse(gh("api", `repos/${REPO}/git/tags/${ref.sha}`)).object;
  const commit = ref.sha;

  // The image built for the release, by digest, so a tag moved later changes nothing.
  const [owner, name] = IMAGE.replace("ghcr.io/", "").split("/");
  let digest = null;
  try {
    const versions = JSON.parse(gh("api", "--paginate", "--slurp", `orgs/${owner}/packages/container/${name}/versions`)).flat();
    digest = versions.find((item) => item.metadata?.container?.tags?.includes(version))?.name ?? null;
  } catch {
    // The CLI may not be allowed to read packages (read:packages). The registry itself answers for a public image.
    const token = (await (await fetch(`https://ghcr.io/token?scope=repository:${owner}/${name}:pull`)).json()).token;
    const response = await fetch(`https://ghcr.io/v2/${owner}/${name}/manifests/${version}`, {
      method: "HEAD",
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json" },
    });
    if (response.status === 401 || response.status === 403) throw new Error(`${IMAGE} is private, so stations can't download it either. Make the package public on GitHub, then sign.`);
    digest = response.headers.get("docker-content-digest");
  }
  if (!digest || !/^sha256:[0-9a-f]{64}$/.test(digest)) throw new Error(`There's no ${IMAGE}:${version} image yet. Wait for the image workflow to finish, then sign.`);
  const image = `${IMAGE}@${digest}`;

  const manifest = JSON.stringify({ name: "auvyra", channel: "releases", version, commit, sha256, image });
  const signature = sign(null, Buffer.from(manifest), privateKey).toString("base64");
  if (!verify(null, Buffer.from(manifest), createPublicKey(privateKey), Buffer.from(signature, "base64"))) throw new Error("The signature didn't verify.");

  writeFileSync(path.join(work, "release.json"), manifest);
  writeFileSync(path.join(work, "release.json.sig"), signature);
  gh("release", "upload", tag, "-R", REPO, "--clobber", path.join(work, "release.json"), path.join(work, "release.json.sig"));
  console.log(`Signed ${tag}: commit ${commit.slice(0, 7)}, zip ${sha256.slice(0, 12)}…, image ${digest.slice(0, 19)}…`);
  console.log("Uploaded release.json and release.json.sig to the release. auvyra.org offers it to stations from now on.");
} finally {
  rmSync(work, { recursive: true, force: true });
}
