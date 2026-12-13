import type {
  ComputePolicy,
  ComputeRole,
  PeerCapabilities,
} from '../../types/rpg';

export interface BalancedCandidate {
  accountId: string;
  peerId: string;
  score: number;
  reason: string;
}

function scoreCandidateForRole(
  role: ComputeRole,
  cap: PeerCapabilities
): { score: number; reason: string } {
  let score = 0;
  let reason = 'Local fallback';

  // Volunteered Server Manager gets strong priority across all compute roles
  if (cap.volunteerServerManager) {
    score += 35;
  }

  if (role === 'llm') {
    if (cap.hasCustomLlm) {
      score += 48;
      reason = `Custom API (${cap.llmModelLabel})`;
    } else if (cap.llmProvider === 'onnx' && cap.onnxLlmReady) {
      score += cap.hasWebGpu ? 46 : 36;
      reason = `Local ONNX LLM (${cap.llmModelLabel})`;
    } else if (cap.llmProvider === 'onnx') {
      score += 24;
      reason = `ONNX LLM (${cap.llmModelLabel})`;
    } else if (cap.hasHordeKey) {
      const kudosBonus = Math.min(18, Math.floor(Math.max(0, cap.hordeKudos ?? 0) / 2500));
      score += 26 + kudosBonus;
      reason = `Horde Key (${cap.hordeKudos ?? 0} kudos)`;
    } else {
      score += 12;
      reason = 'AI Horde (Anon 00000)';
    }
    // Load balancing spread: penalize peers who already ran more text turns
    score -= cap.textJobs * 7;
  } else if (role === 'image') {
    if (cap.hasCustomImage) {
      score += 48;
      reason = `Custom Image API (${cap.imageModelLabel})`;
    } else if (cap.hasHordeKey) {
      const kudosBonus = Math.min(18, Math.floor(Math.max(0, cap.hordeKudos ?? 0) / 2500));
      score += 26 + kudosBonus;
      reason = `Horde Key (${cap.hordeKudos ?? 0} kudos)`;
    } else {
      score += 12;
      reason = 'AI Horde Image (Anon 00000)';
    }
    score -= cap.imageJobs * 8;
  } else {
    // RAG prefers a stronger PC hosting ready ONNX or local OpenAI-compat embeddings
    if (cap.ragProvider === 'onnx' && cap.ragReady) {
      score += cap.hasWebGpu ? 50 : 45;
      reason = `ONNX Ready (${cap.ragModel})`;
    } else if (cap.ragProvider === 'openai-compat') {
      score += 40;
      reason = `Embeddings API (${cap.ragModel})`;
    } else if (cap.ragProvider === 'onnx') {
      score += 22;
      reason = `ONNX (${cap.ragModel})`;
    } else {
      score += 8;
      reason = 'BM25 Instant';
    }
    score -= cap.ragJobs * 2;
  }

  if (cap.volunteerServerManager) {
    reason = `Server Mgr · ${reason}`;
  }

  // Strongly penalize peers experiencing recent errors/rate-limits so load shifts away automatically
  score -= cap.recentFailures * 22;

  return { score, reason };
}

/**
 * Selects an ordered list of eligible online peers (`[primary, failover1, ...]`)
 * for a given compute role (`llm` | `image` | `rag`), respecting Manual Pins
 * or dynamically balancing usage across contributing clients in `auto` mode.
 */
export function selectComputeCandidates(params: {
  role: ComputeRole;
  policy: ComputePolicy;
  capabilitiesMap: Record<string, PeerCapabilities>;
  onlineAccountIds: string[];
  hostAccountId: string;
  hostPeerId: string;
}): BalancedCandidate[] {
  const { role, policy, capabilitiesMap, onlineAccountIds, hostAccountId, hostPeerId } = params;
  const onlineSet = new Set(onlineAccountIds);
  onlineSet.add(hostAccountId);

  const pinnedAccountId =
    role === 'llm'
      ? policy.pinnedLlmAccountId
      : role === 'image'
        ? policy.pinnedImageAccountId
        : policy.pinnedRagAccountId;

  const eligible: BalancedCandidate[] = [];

  for (const accountId of onlineSet) {
    const cap = capabilitiesMap[accountId];
    if (!cap) continue;
    const isHost = accountId === hostAccountId;
    const isPinned = policy.balancingMode === 'manual' && pinnedAccountId === accountId;
    const isSharing = cap.shareCompute || cap.volunteerServerManager;

    if (!isHost && !isSharing && !isPinned) {
      continue;
    }

    const { score, reason } = scoreCandidateForRole(role, cap);
    eligible.push({
      accountId,
      peerId: cap.peerId,
      score: isPinned ? score + 1000 : score,
      reason: isPinned ? `Pinned · ${reason}` : reason,
    });
  }

  eligible.sort((a, b) => b.score - a.score || a.accountId.localeCompare(b.accountId));

  if (!eligible.some((c) => c.accountId === hostAccountId)) {
    eligible.push({
      accountId: hostAccountId,
      peerId: hostPeerId,
      score: -999,
      reason: 'Host fallback',
    });
  }

  return eligible;
}
