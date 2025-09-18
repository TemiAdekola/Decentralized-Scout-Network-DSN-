import { describe, it, expect, beforeEach, vi } from 'vitest';
import { stringUtf8CV, uintCV } from '@stacks/transactions';

interface Evaluation {
  playerId: string;
  scoutId: string;
  rating: number;
  skills: string;
  timestamp: number;
  weight: number;
  reviewCount: number;
  totalReviewScore: number;
}

interface Review {
  score: number;
  timestamp: number;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

const ERR_NOT_AUTHORIZED = 100;
const ERR_EVALUATION_NOT_FOUND = 106;
const ERR_ALREADY_REVIEWED = 109;
const ERR_INVALID_REVIEW = 110;
const ERR_INVALID_WEIGHT = 108;

class EvaluationVaultMock {
  state: {
    nextEvalId: number;
    admin: string;
    scoutRegistryContract: string | null;
    reputationEngineContract: string | null;
    evaluations: Map<number, Evaluation>;
    reviews: Map<string, Review>;
  } = {
    nextEvalId: 1,
    admin: 'ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM',
    scoutRegistryContract: null,
    reputationEngineContract: null,
    evaluations: new Map(),
    reviews: new Map(),
  };
  blockHeight: number = 0;
  caller: string = 'ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM';
  scoutRegistryMock = {
    getScout: vi.fn((principal: string): Result<{ verified: boolean }> => ({
      ok: true,
      value: { verified: true }
    }))
  };
  reputationEngineMock = {
    updateRep: vi.fn((scoutId: string, delta: number): Result<boolean> => ({
      ok: true,
      value: true
    }))
  };

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      nextEvalId: 1,
      admin: 'ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM',
      scoutRegistryContract: null,
      reputationEngineContract: null,
      evaluations: new Map(),
      reviews: new Map(),
    };
    this.blockHeight = 0;
    this.caller = 'ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM';
    vi.resetAllMocks();
    this.scoutRegistryMock.getScout.mockImplementation((principal: string): Result<{ verified: boolean }> => ({
      ok: true,
      value: { verified: true }
    }));
    this.reputationEngineMock.updateRep.mockImplementation((scoutId: string, delta: number): Result<boolean> => ({
      ok: true,
      value: true
    }));
  }

  setScoutRegistryContract(contractPrincipal: string): Result<boolean> {
    if (this.caller !== this.state.admin) return { ok: false, value: false };
    if (this.state.scoutRegistryContract !== null) return { ok: false, value: false };
    if (contractPrincipal === 'SP000000000000000000002Q6VF78') return { ok: false, value: false };
    this.state.scoutRegistryContract = contractPrincipal;
    return { ok: true, value: true };
  }

  setReputationEngineContract(contractPrincipal: string): Result<boolean> {
    if (this.caller !== this.state.admin) return { ok: false, value: false };
    if (this.state.reputationEngineContract !== null) return { ok: false, value: false };
    if (contractPrincipal === 'SP000000000000000000002Q6VF78') return { ok: false, value: false };
    this.state.reputationEngineContract = contractPrincipal;
    return { ok: true, value: true };
  }

  submitEvaluation(playerId: string, rating: number, skills: string, weight: number): Result<number> {
    if (!this.state.scoutRegistryContract) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (playerId === 'SP000000000000000000002Q6VF78') return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (this.caller === 'SP000000000000000000002Q6VF78') return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (rating < 1 || rating > 10) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (skills.length === 0 || skills.length > 256) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (weight > 100) return { ok: false, value: ERR_INVALID_WEIGHT };
    const scoutData = this.scoutRegistryMock.getScout(this.caller);
    if (!scoutData || !scoutData.ok || !scoutData.value.verified) return { ok: false, value: ERR_NOT_AUTHORIZED };

    const evalId = this.state.nextEvalId;
    const evaluation: Evaluation = {
      playerId,
      scoutId: this.caller,
      rating,
      skills,
      timestamp: this.blockHeight,
      weight,
      reviewCount: 0,
      totalReviewScore: 0
    };
    this.state.evaluations.set(evalId, evaluation);
    this.state.nextEvalId++;
    if (this.state.reputationEngineContract) {
      const repResult = this.reputationEngineMock.updateRep(this.caller, 1);
      if (!repResult.ok) return { ok: false, value: false };
    }
    return { ok: true, value: evalId };
  }

  reviewEvaluation(evalId: number, score: number): Result<boolean> {
    if (!this.state.scoutRegistryContract) return { ok: false, value: false };
    const evaluation = this.state.evaluations.get(evalId);
    if (!evaluation) return { ok: false, value: false };
    if (score < 1 || score > 5) return { ok: false, value: false };
    const reviewKey = `${evalId}-${this.caller}`;
    if (this.state.reviews.has(reviewKey)) return { ok: false, value: false };
    const scoutData = this.scoutRegistryMock.getScout(this.caller);
    if (!scoutData || !scoutData.ok || !scoutData.value.verified) return { ok: false, value: false };

    this.state.reviews.set(reviewKey, { score, timestamp: this.blockHeight });
    evaluation.reviewCount++;
    evaluation.totalReviewScore += score;
    this.state.evaluations.set(evalId, evaluation);
    if (this.state.reputationEngineContract) {
      const repResult = this.reputationEngineMock.updateRep(this.caller, 1);
      if (!repResult.ok) return { ok: false, value: false };
    }
    return { ok: true, value: true };
  }

  updateEvaluationWeight(evalId: number, newWeight: number): Result<boolean> {
    const evaluation = this.state.evaluations.get(evalId);
    if (!evaluation) return { ok: false, value: false };
    if (evaluation.scoutId !== this.caller) return { ok: false, value: false };
    if (newWeight > 100) return { ok: false, value: false };
    evaluation.weight = newWeight;
    evaluation.timestamp = this.blockHeight;
    this.state.evaluations.set(evalId, evaluation);
    return { ok: true, value: true };
  }

  getEvaluation(evalId: number): Evaluation | null {
    return this.state.evaluations.get(evalId) || null;
  }

  getReview(evalId: number, reviewerId: string): Review | null {
    return this.state.reviews.get(`${evalId}-${reviewerId}`) || null;
  }
}

describe('EvaluationVault', () => {
  let contract: EvaluationVaultMock;

  beforeEach(() => {
    contract = new EvaluationVaultMock();
    contract.reset();
  });

  it('submits evaluation successfully', () => {
    contract.setScoutRegistryContract('ST2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7');
    contract.setReputationEngineContract('ST3REPUTATION');
    const result = contract.submitEvaluation('ST1SJ3DTE5DN7X54YDH5D64R3G6Y7B948WJW9R0AR', 8, 'Speed: 9, Agility: 7', 50);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(1);
    const evaluation = contract.getEvaluation(1);
    expect(evaluation).toEqual({
      playerId: 'ST1SJ3DTE5DN7X54YDH5D64R3G6Y7B948WJW9R0AR',
      scoutId: 'ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM',
      rating: 8,
      skills: 'Speed: 9, Agility: 7',
      timestamp: 0,
      weight: 50,
      reviewCount: 0,
      totalReviewScore: 0
    });
    expect(contract.reputationEngineMock.updateRep).toHaveBeenCalledWith('ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM', 1);
  });

  it('reviews evaluation successfully', () => {
    contract.setScoutRegistryContract('ST2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7');
    contract.setReputationEngineContract('ST3REPUTATION');
    contract.submitEvaluation('ST1SJ3DTE5DN7X54YDH5D64R3G6Y7B948WJW9R0AR', 8, 'Speed: 9', 50);
    contract.caller = 'ST3N4AJFZZYC4BK99H53XP8KDGXFGQ2PRS4KZ6Z6';
    contract.scoutRegistryMock.getScout.mockReturnValue({ ok: true, value: { verified: true } });
    const result = contract.reviewEvaluation(1, 4);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const evaluation = contract.getEvaluation(1);
    expect(evaluation?.reviewCount).toBe(1);
    expect(evaluation?.totalReviewScore).toBe(4);
    const review = contract.getReview(1, 'ST3N4AJFZZYC4BK99H53XP8KDGXFGQ2PRS4KZ6Z6');
    expect(review).toEqual({ score: 4, timestamp: 0 });
    expect(contract.reputationEngineMock.updateRep).toHaveBeenCalledWith('ST3N4AJFZZYC4BK99H53XP8KDGXFGQ2PRS4KZ6Z6', 1);
  });

  it('rejects review for non-existent evaluation', () => {
    contract.setScoutRegistryContract('ST2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7');
    const result = contract.reviewEvaluation(99, 4);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it('rejects review if already reviewed', () => {
    contract.setScoutRegistryContract('ST2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7');
    contract.setReputationEngineContract('ST3REPUTATION');
    contract.submitEvaluation('ST1SJ3DTE5DN7X54YDH5D64R3G6Y7B948WJW9R0AR', 8, 'Speed: 9', 50);
    contract.caller = 'ST3N4AJFZZYC4BK99H53XP8KDGXFGQ2PRS4KZ6Z6';
    contract.scoutRegistryMock.getScout.mockReturnValue({ ok: true, value: { verified: true } });
    contract.reviewEvaluation(1, 4);
    const result = contract.reviewEvaluation(1, 3);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it('rejects review with invalid score', () => {
    contract.setScoutRegistryContract('ST2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7');
    contract.submitEvaluation('ST1SJ3DTE5DN7X54YDH5D64R3G6Y7B948WJW9R0AR', 8, 'Speed: 9', 50);
    contract.caller = 'ST3N4AJFZZYC4BK99H53XP8KDGXFGQ2PRS4KZ6Z6';
    contract.scoutRegistryMock.getScout.mockReturnValue({ ok: true, value: { verified: true } });
    const result = contract.reviewEvaluation(1, 6);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it('updates evaluation weight successfully', () => {
    contract.setScoutRegistryContract('ST2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7');
    contract.submitEvaluation('ST1SJ3DTE5DN7X54YDH5D64R3G6Y7B948WJW9R0AR', 8, 'Speed: 9', 50);
    const result = contract.updateEvaluationWeight(1, 75);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const evaluation = contract.getEvaluation(1);
    expect(evaluation?.weight).toBe(75);
    expect(evaluation?.timestamp).toBe(0);
  });

  it('rejects weight update for non-existent evaluation', () => {
    contract.setScoutRegistryContract('ST2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7');
    const result = contract.updateEvaluationWeight(99, 75);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it('rejects weight update by non-scout', () => {
    contract.setScoutRegistryContract('ST2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7');
    contract.submitEvaluation('ST1SJ3DTE5DN7X54YDH5D64R3G6Y7B948WJW9R0AR', 8, 'Speed: 9', 50);
    contract.caller = 'ST3N4AJFZZYC4BK99H53XP8KDGXFGQ2PRS4KZ6Z6';
    const result = contract.updateEvaluationWeight(1, 75);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it('rejects weight update with invalid weight', () => {
    contract.setScoutRegistryContract('ST2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7');
    contract.submitEvaluation('ST1SJ3DTE5DN7X54YDH5D64R3G6Y7B948WJW9R0AR', 8, 'Speed: 9', 50);
    const result = contract.updateEvaluationWeight(1, 101);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it('sets scout registry contract successfully', () => {
    const result = contract.setScoutRegistryContract('ST2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7');
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.scoutRegistryContract).toBe('ST2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7');
  });

  it('rejects scout registry contract setting by non-admin', () => {
    contract.caller = 'ST3N4AJFZZYC4BK99H53XP8KDGXFGQ2PRS4KZ6Z6';
    const result = contract.setScoutRegistryContract('ST2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7');
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it('sets reputation engine contract successfully', () => {
    const result = contract.setReputationEngineContract('ST3REPUTATION');
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.reputationEngineContract).toBe('ST3REPUTATION');
  });
});