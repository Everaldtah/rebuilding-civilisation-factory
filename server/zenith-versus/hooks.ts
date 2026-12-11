// The Alliance Wars hooks the Versus service calls (server/zenith-versus/alliance.ts behind versus.ts AllianceHooks):
// the card's tag, the war a raid counts for (launch), the war points (finish), the request layer and the upkeep tick.
import { allianceAward, allianceRequest, allianceRewards, allianceTagOf, allianceTick, allianceWarFor } from './alliance';
import type { AllianceHooks } from './versus';

export const allianceHooks: AllianceHooks = {
  tagOf: (io, vid) => allianceTagOf(io, vid),
  warFor: (io, atk, def, now, liberation) => allianceWarFor(io, atk, def, now, liberation),
  award: (io, war, res, now) => allianceAward(io, war as Parameters<typeof allianceAward>[1], res, now),
  request: (ctx, action, args) => allianceRequest(ctx, action, args),
  tick: (io, now, owner) => allianceTick(io, now, owner),
  rewards: async (io, vid) => (await allianceRewards(io, vid)).own,
};
