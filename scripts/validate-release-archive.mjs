import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import zlib from "node:zlib";

const [, , archivePath, version, ...extraRequiredEntries] = process.argv;

if (!archivePath || !version) {
  throw new Error(
    "用法：node scripts/validate-release-archive.mjs <发布包> <版本号> [额外必需文件...]",
  );
}

function readTarString(buffer, offset, length) {
  const field = buffer.subarray(offset, offset + length);
  const nulIndex = field.indexOf(0);
  return field.subarray(0, nulIndex >= 0 ? nulIndex : field.length).toString("utf8").trim();
}

function readTarNumber(buffer, offset, length) {
  const field = buffer.subarray(offset, offset + length);
  if ((field[0] & 0x80) !== 0) {
    let value = BigInt(field[0] & 0x7f);
    for (let index = 1; index < field.length; index += 1) {
      value = (value << 8n) | BigInt(field[index]);
    }
    return Number(value);
  }

  const value = readTarString(buffer, offset, length).replace(/\0/g, "").trim();
  return value ? Number.parseInt(value, 8) : 0;
}

function parsePaxPath(data) {
  const text = data.toString("utf8");
  let offset = 0;
  let archivePathValue = null;

  while (offset < text.length) {
    const spaceIndex = text.indexOf(" ", offset);
    if (spaceIndex < 0) break;
    const recordLength = Number.parseInt(text.slice(offset, spaceIndex), 10);
    if (!Number.isFinite(recordLength) || recordLength <= 0) break;
    const record = text.slice(spaceIndex + 1, offset + recordLength - 1);
    const equalsIndex = record.indexOf("=");
    if (equalsIndex >= 0 && record.slice(0, equalsIndex) === "path") {
      archivePathValue = record.slice(equalsIndex + 1);
    }
    offset += recordLength;
  }

  return archivePathValue;
}

function normalizeArchivePath(value) {
  return value.replace(/^\.\//, "").replace(/\/+$/, "");
}

function parseTarEntries(buffer) {
  const entries = [];
  let offset = 0;
  let pendingLongPath = null;
  let pendingPaxPath = null;

  while (offset + 512 <= buffer.length) {
    const header = buffer.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;

    const name = readTarString(header, 0, 100);
    const prefix = readTarString(header, 345, 155);
    const headerPath = prefix ? `${prefix}/${name}` : name;
    const size = readTarNumber(header, 124, 12);
    const type = String.fromCharCode(header[156] || 0);
    const dataOffset = offset + 512;
    const data = buffer.subarray(dataOffset, dataOffset + size);

    if (type === "L") {
      pendingLongPath = data.toString("utf8").replace(/\0.*$/s, "").trim();
    } else if (type === "x") {
      pendingPaxPath = parsePaxPath(data);
    } else if (type !== "g") {
      const effectivePath = normalizeArchivePath(
        pendingPaxPath || pendingLongPath || headerPath,
      );
      entries.push({
        path: effectivePath,
        size,
        type,
        data,
      });
      pendingLongPath = null;
      pendingPaxPath = null;
    }

    offset = dataOffset + Math.ceil(size / 512) * 512;
  }

  return entries;
}

function findForbiddenReason(entryPath) {
  if (!entryPath) return "空路径";
  const posixPath = path.posix;
  const parts = entryPath.split("/").filter(Boolean);
  if (posixPath.isAbsolute(entryPath) || parts.includes("..")) return "不安全路径";
  if (parts.some((part) => part.startsWith("._"))) return "AppleDouble 元数据";
  if (parts.some((part) => part === ".env" || part.startsWith(".env."))) return "环境文件";
  if (parts.some((part) => [
    ".git",
    "node_modules",
    "releases",
    "backups",
    "logs",
    "uploads",
    "AGENTS.md",
    ".DS_Store",
    "__pycache__",
    ".pytest_cache",
    ".cache",
  ].includes(part))) return "禁止文件或目录";
  if (parts.some((part) => part.startsWith(".deploy-stage."))) return "部署暂存目录";
  if (parts.some((part) => /\.(?:bak|backup|log)$/i.test(part))) return "本地备份或日志";
  return null;
}

const compressedArchive = fs.readFileSync(archivePath);
if (compressedArchive.length === 0) throw new Error("发布包为空");
const entries = parseTarEntries(zlib.gunzipSync(compressedArchive));
if (entries.length === 0) throw new Error("发布包没有可读取的 tar 成员");

const forbiddenEntries = entries
  .map((entry) => ({ path: entry.path, reason: findForbiddenReason(entry.path) }))
  .filter((entry) => entry.reason);
if (forbiddenEntries.length > 0) {
  const details = forbiddenEntries
    .map((entry) => `- ${entry.path}: ${entry.reason}`)
    .join("\n");
  throw new Error(`发布包包含禁止内容：\n${details}`);
}

const entryMap = new Map(entries.map((entry) => [entry.path, entry]));
const requiredEntries = [
  "dist/ticketBoot.js",
  "dist/public/index.html",
  "package.json",
  "package-lock.json",
  "scripts/runtime-lock-fingerprint.mjs",
  `docs/VERSION_SNAPSHOT_v${version}-local.md`,
  `docs/DEPLOY_v${version}-local.md`,
  ...extraRequiredEntries.map(normalizeArchivePath),
];

for (const requiredEntry of requiredEntries) {
  const entry = entryMap.get(requiredEntry);
  if (!entry || entry.size <= 0) {
    throw new Error(`发布包缺少非空文件：${requiredEntry}`);
  }
}

const assets = entries.filter((entry) =>
  entry.path.startsWith("dist/public/assets/")
  && entry.path.split("/").length === 4
  && entry.size > 0
);
if (assets.length === 0) throw new Error("发布包缺少非空前端资源");

for (const packageFile of ["package.json", "package-lock.json"]) {
  const parsed = JSON.parse(entryMap.get(packageFile).data.toString("utf8"));
  if (parsed.version !== version) {
    throw new Error(`${packageFile} 版本号为 ${parsed.version}，预期为 ${version}`);
  }
}

console.log(
  `发布包原始成员校验通过：${entries.length} 项，前端资源 ${assets.length} 项，AppleDouble 0 项`,
);
