// The proof of work TensorPass's gateway asks of a page before its free answers, on ALTCHA's scheme
// (https://altcha.org): the gateway gives a salt and the SHA-256 of the salt followed by a secret number up to
// `maxNumber`, and the page tries each number from 0 until the hash matches. Web Crypto computes each hash, a batch at
// a time, so the page keeps answering the visitor while it searches. The gateway checks the number, and a number opens
// one pass for the visitor and the site it was given to.

export interface ProofChallenge {
  algorithm: string;
  salt: string;
  challenge: string;
  maxNumber: number;
  signature: string;
}

export interface ProofSolution extends ProofChallenge {
  number: number;
}

// The hashes asked of Web Crypto together, between two moments the page gives back to the browser.
const BATCH = 64;

const hex = (buffer: ArrayBuffer) => Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0'))
  .join('');

/**
 * The challenge with the number that solves it, or null when no number up to `maxNumber` does.
 */
export async function solveProof(challenge: ProofChallenge): Promise<ProofSolution | null> {
  const encoder = new TextEncoder();
  for (let start = 0; start <= challenge.maxNumber; start += BATCH) {
    const count = Math.min(BATCH, challenge.maxNumber - start + 1);
    const numbers = Array.from({ length: count }, (_, index) => start + index);
    const hashes = await Promise.all(numbers.map((number) => crypto.subtle.digest('SHA-256',
      encoder.encode(`${challenge.salt}${number}`))));
    const found = hashes.findIndex((hash) => hex(hash) === challenge.challenge);
    if (found >= 0) {
      return { ...challenge, number: numbers[found] };
    }
  }
  return null;
}
