'use strict';

const { constants, createReadStream } = require('node:fs');
const fs = require('node:fs/promises');
const { get } = require('node:https');
const { createHash } = require('node:crypto');
const path = require('node:path');
const rules = require('./setup-rules.cjs');
const { processStart } = require('./engine.cjs');

class TransferError extends Error {
  constructor(reason, damaged = false) {
    super(reason);
    this.reason = reason;
    this.damaged = damaged;
  }
}

function noConsent() {
  return new rules.SetupError('consent.required', 'The agreed download is unavailable.', {}, 2);
}

function approvedItems(record, id, sources) {
  if (!record?.download || record.download.id !== id || record.download.endedAt) throw noConsent();
  const approved = new Map(sources.models.flatMap((model) => model.files
    .filter((file) => !model.incomplete.includes(file.name)).map((file) => [file.name, file])));
  const consent = record.consents.find((item) => item.id === record.download.consentId);
  if (consent?.kind !== 'download') throw noConsent();
  return record.download.files.map((file) => {
    const item = consent.items.find((item) => item.name === file.name);
    const entry = approved.get(file.name);
    if (!item || item.usedAt || entry?.access !== 'open' || entry.size !== file.size || item.size !== file.size
      || entry.source.url !== file.source || item.source !== file.source
      || path.basename(item.destination) !== file.name || path.dirname(item.destination) !== path.dirname(file.partialPath)
      || !path.basename(file.partialPath).startsWith(file.name + '.aimovie-')
      || !/^\.aimovie-[0-9a-f-]{36}\.part$/i.test(path.basename(file.partialPath).slice(file.name.length))) {
      throw noConsent();
    }
    return { ...file, destination: item.destination, sha256: entry.sha256 };
  });
}

function authorizedAddress(value, hosts) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new TransferError('host_not_allowed');
  }
  if (url.protocol !== 'https:' || !hosts.includes(url.hostname) || url.username || url.password || url.hash) {
    throw new TransferError('host_not_allowed');
  }
  return url;
}

async function responseFor(source, offset, { hosts, signal, ca }) {
  let url = authorizedAddress(source, hosts);
  for (let count = 0; count <= 5; count++) {
    const response = await new Promise((resolve, reject) => {
      const request = get(url, {
        headers: offset ? { range: 'bytes=' + offset + '-' } : {},
        signal, ca,
      }, resolve);
      request.on('error', reject);
      request.setTimeout(10_000, () => request.destroy(new TransferError('connection_lost')));
    });
    if (![301, 302, 303, 307, 308].includes(response.statusCode)) return response;
    response.destroy();
    if (!response.headers.location || count === 5) throw new TransferError('host_not_allowed');
    try {
      url = authorizedAddress(new URL(response.headers.location, url), hosts);
    } catch {
      throw new TransferError('host_not_allowed');
    }
  }
  throw new TransferError('host_not_allowed');
}

async function metadata(file) {
  try {
    return await fs.lstat(file);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function storageAvailable(folder) {
  const volume = await fs.statfs(folder, { bigint: true });
  return Number(volume.bsize * volume.bavail);
}

async function remainingSpace(items, directory, readFree) {
  const device = (await fs.stat(directory)).dev;
  let size = 0;
  let received = 0;
  for (const item of items) {
    const folder = path.dirname(item.destination);
    if ((await fs.stat(folder)).dev !== device) continue;
    size += item.size;
    const before = item.state === 'damaged' ? null : await metadata(item.partialPath);
    if (before?.isFile()) received += Math.min(item.size, before.size);
  }
  if (await readFree(directory) < size + Math.ceil(size / 10) - received) throw new TransferError('no_space');
}

async function publish(partialPath, destination) {
  try {
    // A hard link publishes a complete file atomically and cannot overwrite an existing name.
    await fs.link(partialPath, destination);
    return;
  } catch (error) {
    if (error.code === 'EEXIST') throw new TransferError('name_taken');
    if (!['ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EPERM'].includes(error.code)) throw error;
  }
  // Some disks, such as exFAT, have no hard links. Reserve the free name first, then move the file onto it.
  try {
    await (await fs.open(destination, 'wx', 0o600)).close();
  } catch (error) {
    if (error.code === 'EEXIST') throw new TransferError('name_taken');
    throw error;
  }
  const reserved = async () => {
    const current = await metadata(destination);
    return Boolean(current?.isFile() && current.size === 0);
  };
  if (!await reserved()) throw new TransferError('name_taken');
  try {
    await fs.rename(partialPath, destination);
  } catch (error) {
    if (await reserved()) await fs.unlink(destination);
    throw error;
  }
}

async function transfer(file, options) {
  const { signal, progress } = options;
  const folder = path.dirname(file.destination);
  if (await fs.realpath(folder) !== folder || await metadata(file.destination)) throw new TransferError('name_taken');
  const prior = await metadata(file.partialPath);
  if (prior && !prior.isFile()) throw new TransferError('name_taken');
  const flags = constants.O_RDWR | constants.O_NOFOLLOW | (prior ? 0 : constants.O_CREAT | constants.O_EXCL);
  const handle = await fs.open(file.partialPath, flags, 0o600);
  let received = 0;
  try {
    const opened = await handle.stat();
    if (!opened.isFile() || (prior && (opened.dev !== prior.dev || opened.ino !== prior.ino))) {
      throw new TransferError('name_taken');
    }
    signal?.throwIfAborted();
    if (file.state === 'damaged' || opened.size > file.size) await handle.truncate(0);
    else received = opened.size;
    await progress('downloading', received);
    if (received < file.size) {
      const response = await responseFor(file.source, received, options);
      try {
        if ([401, 403].includes(response.statusCode)) throw new TransferError('source_refused');
        if (response.statusCode === 200 && received) {
          await handle.truncate(0);
          received = 0;
        } else if (response.statusCode === 206) {
          if (response.headers['content-range'] !== 'bytes ' + received + '-' + (file.size - 1) + '/' + file.size) {
            throw new TransferError('size_mismatch', true);
          }
        } else if (response.statusCode !== 200) {
          throw new TransferError('connection_lost');
        }
        const length = response.headers['content-length'];
        if (length !== undefined && Number(length) !== file.size - received) throw new TransferError('size_mismatch', true);
        let lastSaved = Date.now();
        for await (const chunk of response) {
          signal?.throwIfAborted();
          if (received + chunk.length > file.size) throw new TransferError('size_mismatch', true);
          let written = 0;
          while (written < chunk.length) {
            const result = await handle.write(chunk, written, chunk.length - written, received);
            if (!result.bytesWritten) throw new TransferError('no_space');
            written += result.bytesWritten;
            received += result.bytesWritten;
          }
          if (Date.now() - lastSaved >= 5000) {
            await progress('downloading', received);
            lastSaved = Date.now();
          }
        }
        if (!response.complete) throw new TransferError('connection_lost');
      } finally {
        response.destroy();
      }
    }
    if (received !== file.size || (await handle.stat()).size !== file.size) {
      throw new TransferError('size_mismatch', true);
    }
    await progress('verifying', received);
    if (file.sha256 !== null) {
      const digest = createHash('sha256');
      for await (const chunk of handle.createReadStream({ autoClose: false, start: 0 })) {
        signal?.throwIfAborted();
        digest.update(chunk);
      }
      if (digest.digest('hex') !== file.sha256.toLowerCase()) throw new TransferError('checksum_mismatch', true);
    }
    await handle.sync();
    signal?.throwIfAborted();
    // Some disks give a file its final identity only after the first write, so read it again here.
    const written = await handle.stat();
    const current = await metadata(file.partialPath);
    if (!current?.isFile() || written.dev !== current.dev || written.ino !== current.ino
      || current.size !== file.size || await fs.realpath(folder) !== folder) throw new TransferError('name_taken');
    await publish(file.partialPath, file.destination);
    return { size: current.size, modifiedAt: current.mtime.toISOString(),
      checksum: file.sha256 === null ? 'not_published' : 'match' };
  } finally {
    await handle.close();
  }
}

async function runDownload(id, { directory = rules.progressDirectory(), sources = rules.readSources(),
  freeSpace = storageAvailable, signal, ca, identity } = {}) {
  const before = rules.readRecord(directory);
  approvedItems(before, id, sources);
  const startedAt = identity ?? String(await processStart(process.pid) ?? '');
  if (!startedAt) throw new rules.SetupError('download.start_failed', 'The download process could not be identified.');
  await rules.updateRecord((record) => {
    approvedItems(record, id, sources);
    if (record.download.process) throw noConsent();
    record.download.process = { pid: process.pid, startedAt };
  }, directory);
  const update = (write) => rules.updateRecord((record) => {
    if (record.download?.id !== id || record.download.process?.pid !== process.pid
      || record.download.process.startedAt !== startedAt || record.download.endedAt) throw noConsent();
    return write(record);
  }, directory);
  try {
    while (true) {
      const record = rules.readRecord(directory);
      const files = approvedItems(record, id, sources);
      const [file] = files;
      if (!file) break;
      const progress = (state, receivedBytes) => update((latest) => {
        const row = latest.download.files.find((item) => item.name === file.name);
        Object.assign(row, { state, receivedBytes });
        delete row.reason;
      });
      try {
        signal?.throwIfAborted();
        await remainingSpace(files, path.dirname(file.destination), freeSpace);
        const result = await transfer(file, { signal, ca, hosts: sources.hosts, progress });
        await update((latest) => {
          const now = new Date().toISOString();
          const model = sources.models.find(({ files }) => files.some(({ name }) => name === file.name)).id;
          rules.saveFileFacts(latest, model, { name: file.name, path: file.destination, expectedSha256: file.sha256, at: now, ...result });
          latest.consents.find((item) => item.id === latest.download.consentId).items
            .find((item) => item.name === file.name).usedAt = now;
          latest.download.files = latest.download.files.filter((item) => item.name !== file.name);
        });
        const [partial, destination] = await Promise.all([metadata(file.partialPath), metadata(file.destination)]);
        if (partial?.isFile() && partial.dev === destination?.dev && partial.ino === destination.ino) {
          await fs.unlink(file.partialPath);
        }
      } catch (error) {
        if (error instanceof rules.SetupError) throw error;
        const reason = signal?.aborted ? 'stopped' : error.reason
          ?? (error.code === 'ENOSPC' ? 'no_space' : 'connection_lost');
        const current = await metadata(file.partialPath).catch(() => null);
        await update((latest) => {
          const row = latest.download.files.find((item) => item.name === file.name);
          if (!row) return;
          Object.assign(row, { state: error.damaged ? 'damaged' : 'interrupted', reason,
            receivedBytes: current?.isFile() ? Math.min(file.size, current.size) : 0 });
        });
        break;
      }
    }
  } finally {
    await update((latest) => { latest.download.endedAt = new Date().toISOString(); });
  }
}

if (require.main === module) {
  const [id, unexpected] = process.argv.slice(2);
  if (!/^download-[a-f0-9-]{36}$/i.test(id ?? '') || unexpected !== undefined) process.exitCode = 1;
  else {
    const stop = new AbortController();
    process.on('SIGTERM', () => stop.abort());
    process.on('SIGINT', () => stop.abort());
    runDownload(id, { signal: stop.signal }).catch((error) => {
      process.stderr.write((error.code ?? 'download.start_failed') + '\n');
      process.exitCode = 1;
    });
  }
}

module.exports = { runDownload, storageAvailable };
