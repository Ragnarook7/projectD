const VOICE_OPUS_PARAMS: ReadonlyArray<readonly [string, string]> = [
  ["minptime", "10"],
  ["usedtx", "1"],
  ["useinbandfec", "1"],
  ["maxaveragebitrate", "64000"],
];

const SCREEN_AUDIO_OPUS_PARAMS: ReadonlyArray<readonly [string, string]> = [
  ["minptime", "10"],
  ["useinbandfec", "1"],
  ["stereo", "1"],
  ["sprop-stereo", "1"],
  ["maxaveragebitrate", "160000"],
];

export interface OpusSdpOptions {
  screenAudioMids?: ReadonlySet<string>;
  screenAudioTrackIds?: ReadonlySet<string>;
}

function findOpusPayloadTypes(lines: string[]): string[] {
  const payloadTypes: string[] = [];
  const rtpmapPattern = /^a=rtpmap:(\d+)\s+opus\/48000(?:\/\d+)?$/i;
  for (const line of lines) {
    const match = rtpmapPattern.exec(line.trim());
    if (match?.[1]) {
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

function mergeFmtpParameters(
  existingParams: string,
  targetParams: ReadonlyArray<readonly [string, string]>,
  removeKeys: ReadonlySet<string>,
): string {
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
      paramMap.set(pair.slice(0, eqIdx).trim(), pair.slice(eqIdx + 1).trim());
    }
  }
  for (const key of removeKeys) {
    paramMap.delete(key);
  }
  for (const [key, value] of targetParams) {
    paramMap.set(key, value);
  }

  return Array.from(paramMap.entries())
    .map(([key, value]) => (value.length > 0 ? `${key}=${value}` : key))
    .join(";");
}

function isScreenAudioSection(
  sectionLines: string[],
  options?: OpusSdpOptions,
): boolean {
  const mids = options?.screenAudioMids;
  const trackIds = options?.screenAudioTrackIds;
  if ((!mids || mids.size === 0) && (!trackIds || trackIds.size === 0)) {
    return false;
  }
  for (const rawLine of sectionLines) {
    const line = rawLine.trim();
    if (mids && mids.size > 0) {
      const midMatch = /^a=mid:(\S+)$/i.exec(line);
      if (midMatch?.[1] && mids.has(midMatch[1])) {
        return true;
      }
    }
    if (trackIds && trackIds.size > 0 && line.startsWith("a=msid:")) {
      const tokens = line.slice("a=msid:".length).trim().split(/\s+/);
      if (tokens[1] && trackIds.has(tokens[1])) {
        return true;
      }
    }
  }
  return false;
}

function tuneAudioSection(
  sectionLines: string[],
  opusPayloadTypes: string[],
  isScreenAudio: boolean,
): string[] {
  const opusSet = new Set(opusPayloadTypes);
  const targetParams = isScreenAudio ? SCREEN_AUDIO_OPUS_PARAMS : VOICE_OPUS_PARAMS;
  const removeKeys = isScreenAudio ? new Set(["usedtx"]) : new Set<string>();
  const updatedFmtp = new Set<string>();
  const out: string[] = [];

  for (let i = 0; i < sectionLines.length; i += 1) {
    const rawLine = sectionLines[i] ?? "";
    if (i === 0) {
      out.push(reorderAudioMediaLine(rawLine, opusPayloadTypes));
      continue;
    }
    const fmtpMatch = /^a=fmtp:(\d+)\s+(.*)$/i.exec(rawLine.trim());
    if (fmtpMatch?.[1] && opusSet.has(fmtpMatch[1])) {
      const pt = fmtpMatch[1];
      updatedFmtp.add(pt);
      out.push(
        `a=fmtp:${pt} ${mergeFmtpParameters(fmtpMatch[2] ?? "", targetParams, removeKeys)}`,
      );
      continue;
    }
    out.push(rawLine);
  }

  for (const pt of opusPayloadTypes) {
    if (updatedFmtp.has(pt)) {
      continue;
    }
    const rtpmapIndex = out.findIndex((line) => line.trim().startsWith(`a=rtpmap:${pt} `));
    if (rtpmapIndex !== -1) {
      out.splice(
        rtpmapIndex + 1,
        0,
        `a=fmtp:${pt} ${mergeFmtpParameters("", targetParams, removeKeys)}`,
      );
    }
  }

  return out;
}

/**
 * Priorise Opus 48 kHz dans le SDP :
 * - voix micro : usedtx=1, useinbandfec=1, 64 kbps
 * - audio partage d'écran : stéréo, useinbandfec=1, 160 kbps (sans usedtx)
 * Enveloppé dans try/catch pour ne jamais corrompre le SDP.
 */
export function prioritizeOpus48kHz(sdp: string, options?: OpusSdpOptions): string {
  if (!sdp) {
    return sdp;
  }
  try {
    const lineEnding = sdp.includes("\r\n") ? "\r\n" : "\n";
    const lines = sdp.split(/\r?\n/);
    const opusPayloadTypes = findOpusPayloadTypes(lines);
    if (opusPayloadTypes.length === 0) {
      return sdp;
    }

    const result: string[] = [];
    let idx = 0;
    while (idx < lines.length) {
      const current = lines[idx] ?? "";
      if (!current.startsWith("m=audio ")) {
        result.push(current);
        idx += 1;
        continue;
      }

      const sectionLines: string[] = [current];
      idx += 1;
      while (idx < lines.length && !(lines[idx] ?? "").startsWith("m=")) {
        sectionLines.push(lines[idx] ?? "");
        idx += 1;
      }

      const isScreen = isScreenAudioSection(sectionLines, options);
      result.push(...tuneAudioSection(sectionLines, opusPayloadTypes, isScreen));
    }

    return result.join(lineEnding);
  } catch (error) {
    console.warn("[sdp-opus] SDP tuning skipped:", error);
    return sdp;
  }
}
