// Global channel candidate filtering, priority grouping, and weighted random ordering.
import { AiHubError } from './errors.js';
import type { ChannelConfig, RoutingContext } from './types.js';

function matchesFeatureTags(channel: ChannelConfig, requiredTags: readonly string[] | undefined): boolean {
  if (requiredTags === undefined || requiredTags.length === 0) {
    return true;
  }
  const available = new Set(channel.featureTags.map((tag) => tag.trim().toLowerCase()));
  return requiredTags.every((tag) => available.has(tag.trim().toLowerCase()));
}

function matchesCriteria(channel: ChannelConfig, context: RoutingContext): boolean {
  if (!channel.enabled || channel.capability !== context.capability) {
    return false;
  }
  return matchesFeatureTags(channel, context.requiredFeatureTags);
}

function weightedShuffle(channels: readonly ChannelConfig[], random: () => number): ChannelConfig[] {
  const pool = [...channels];
  const ordered: ChannelConfig[] = [];
  while (pool.length > 0) {
    const totalWeight = pool.reduce((sum, item) => sum + Math.max(1, item.weight), 0);
    let target = Math.min(0.999999999, Math.max(0, random())) * totalWeight;
    let chosenIndex = pool.length - 1;
    for (let i = 0; i < pool.length; i += 1) {
      const candidate = pool[i];
      if (candidate === undefined) {
        continue;
      }
      target -= Math.max(1, candidate.weight);
      if (target < 0) {
        chosenIndex = i;
        break;
      }
    }
    const [picked] = pool.splice(chosenIndex, 1);
    if (picked !== undefined) {
      ordered.push(picked);
    }
  }
  return ordered;
}

function orderChannels(
  channels: readonly ChannelConfig[],
  context: RoutingContext,
  random: () => number,
): ChannelConfig[] {
  const preferredIdSet = new Set(context.preferredChannelIds ?? []);
  const preferredChannels = channels.filter((ch) => preferredIdSet.has(ch.id));
  const remainingChannels = channels.filter((ch) => !preferredIdSet.has(ch.id));
  const orderedPreferred = [...preferredChannels].sort((a, b) => {
    const idxA = context.preferredChannelIds?.indexOf(a.id) ?? 0;
    const idxB = context.preferredChannelIds?.indexOf(b.id) ?? 0;
    return idxA - idxB;
  });
  const priorityGroups = new Map<number, ChannelConfig[]>();
  for (const ch of remainingChannels) {
    const priority = ch.priority ?? 0;
    const bucket = priorityGroups.get(priority) ?? [];
    bucket.push(ch);
    priorityGroups.set(priority, bucket);
  }
  const orderedRemaining: ChannelConfig[] = [];
  const sortedPriorities = Array.from(priorityGroups.keys()).sort((a, b) => b - a);
  for (const priority of sortedPriorities) {
    const bucket = priorityGroups.get(priority) ?? [];
    orderedRemaining.push(...weightedShuffle(bucket, random));
  }
  return [...orderedPreferred, ...orderedRemaining];
}

export function buildOrderedCandidates(
  allChannels: readonly ChannelConfig[],
  context: RoutingContext,
  options: { random: () => number },
): ChannelConfig[] {
  const eligible = allChannels.filter((ch) => matchesCriteria(ch, context));
  if (eligible.length === 0) {
    throw new AiHubError(
      'NO_AVAILABLE_CHANNEL',
      `未找到满足条件(${context.capability})的可用模型渠道`,
    );
  }
  return orderChannels(eligible, context, options.random);
}
