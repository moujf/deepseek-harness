/**
 * Portal agent lifecycle vocabulary shared by the registry contract and its
 * remote error details.
 *
 * @module @nanxiaoning/dsh-portal-contract
 */

/** Lifecycle status of an agent definition visible in the portal registry. */
export type AgentStatus = 'draft' | 'pending' | 'published' | 'offline' | 'rejected'
