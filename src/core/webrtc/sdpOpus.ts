const OPUS_TARGET_PARAMS: ReadonlyArray<readonly [string, string]> = [
  ["minptime", "10"],
  ["usedtx", "1"],
  ["useinbandfec", "1"],
  ["maxaveragebitrate", "64000"],
];

function findOpusPayloadTypes(lines: string[]): string[] {
  const payloadTypes: string[] = [];
  const rtpmapPattern = /^a=rtpmap:(\d+)\s+opus\/48000(?:\/\d+)?$/i;

  for (const line of lines) {
    const match = rtpmapPattern.exec(line.trim());
    if (match && match[1]) {
      payloadTypes.push(match[1]);
    }
  }
  return payloadTypes;
}

function reorderAudioMediaLine(line: string, opusPayloadTypes: string[]): string {
  const parts = line.trim().split(/\s+/);
  if (parts.length < 4) {
    return line;
  }
  const header = parts.slice(0, 3);
  const formats = parts.slice(3);
  const opusSet = new Set(opusPayloadTypes);
  const prioritized = opusPayloadTypes.filter((pt) => formats.includes(pt));
  const others = formats.filter((pt) => !opusSet.has(pt));
  return [...header, ...prioritized, ...others].join(" ");
}

function mergeFmtpParameters(existingParams: string): string {
  const pairs = existingParams
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  const paramMap = new Map<string, string>();
  for (const pair of pairs) {
    const eqIdx = pair.indexOf("=");
    if (eqIdx === -1) {
      paramMap.set(pair, "");
    } else {
      const key = pair.slice(0, eqIdx).trim();
      const value = pair.slice(eqIdx + 1).trim();
      paramMap.set(key, value);
    }
  }

  for (const [key, value] of OPUS_TARGET_PARAMS) {
    paramMap.set(key, value);
  }

  return Array.from(paramMap.entries())
    .map(([key, value]) => (value.length > 0 ? `${key}=${value}` : key))
    .join(";");
}

/**
 * Priorise le codec Opus 48 kHz dans le SDP et configure DTX + FEC + bitrate cible 64 kbps.
 */
export function prioritizeOpus48kHz(sdp: string): string {
  if (!sdp) {
    return sdp;
  }

  const lineEnding = sdp.includes("\r\n") ? "\r\n" : "\n";
  const lines = sdp.split(/\r?\n/);
  const opusPayloadTypes = findOpusPayloadTypes(lines);
  if (opusPayloadTypes.length === 0) {
    return sdp;
  }

  const opusSet = new Set(opusPayloadTypes);
  const updatedFmtp = new Set<string>();
  const result: string[] = [];
  let inAudioSection = false;

  for (const rawLine of lines) {
    if (rawLine.startsWith("m=")) {
      inAudioSection = rawLine.startsWith("m=audio ");
      result.push(
        inAudioSection ? reorderAudioMediaLine(rawLine, opusPayloadTypes) : rawLine,
      );
      continue;
    }

    if (inAudioSection) {
      const fmtpMatch = /^a=fmtp:(\d+)\s+(.*)$/i.exec(rawLine.trim());
      if (fmtpMatch && fmtpMatch[1] && opusSet.has(fmtpMatch[1])) {
        const pt = fmtpMatch[1];
        const merged = mergeFmtpParameters(fmtpMatch[2] ?? "");
        updatedFmtp.add(pt);
        result.push(`a=fmtp:${pt} ${merged}`);
        continue;
      }
    }

    result.push(rawLine);
  }

  for (const pt of opusPayloadTypes) {
    if (updatedFmtp.has(pt)) {
      continue;
    }
    const rtpmapIndex = result.findIndex((line) =>
      line.trim().startsWith(`a=rtpmap:${pt} `),
    );
    if (rtpmapIndex !== -1) {
      result.splice(rtpmapIndex + 1, 0, `a=fmtp:${pt} ${mergeFmtpParameters("")}`);
    }
  }

  return result.join(lineEnding);
}
