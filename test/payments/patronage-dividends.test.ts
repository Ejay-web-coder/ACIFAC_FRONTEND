// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { deleteMemberDistribution, fetchDistributions, fetchMyDistributions, previewAmount, ratePercent, saveDistributionYear, saveMemberDistribution, searchDistributionMembers } from '../../src/app/services/distributionsApi'
import { jsonResponse, mockFetch, requestOf } from '../helpers/fetch'

afterEach(() => vi.unstubAllGlobals())

describe('Patronage refund and dividends: the sum shown while typing (previewAmount)', () => {
  test('pool PHP 35,000 / all members PHP 1,000,000 = 3.5000%, x member PHP 20,000 = PHP 700', () => {
    const { rate, amount } = previewAmount(35000, 1000000, 20000)
    expect(ratePercent(rate)).toBe('3.5000%')
    expect(amount).toBe(700)
  })

  test('rounded once to the centavo, half up, as the server does', () => {
    expect(previewAmount(100, 3, 1).amount).toBe(33.33)
    expect(previewAmount(200, 3, 1).amount).toBe(66.67)
  })

  test('no pool, no total of all members, or a member with 0 gives 0', () => {
    expect(previewAmount(0, 1000, 500)).toEqual({ rate: 0, amount: 0 })
    expect(previewAmount(35000, 0, 500)).toEqual({ rate: 0, amount: 0 })
    expect(previewAmount(35000, 1000, 0).amount).toBe(0)
  })

  test('centavos typed in stay exact (no floating point drift)', () => {
    // 0.1 + 0.2 style figures: 35,000.10 / 1,000,000.20 x 20,000.30
    expect(previewAmount(35000.1, 1000000.2, 20000.3).amount).toBe(700.01)
  })
})

describe('Patronage & Dividends requests to the server (distributionsApi)', () => {
  test('the year is sent in the address', async () => {
    const fetchMock = mockFetch(jsonResponse(200, { success: true, data: { year: 2025 } }))
    await expect(fetchDistributions(2025)).resolves.toMatchObject({ year: 2025 })
    expect(requestOf(fetchMock).url).toBe('/api/distributions?year=2025')
  })

  test('saving a member sends both totals as typed to the kind, year and member', async () => {
    const fetchMock = mockFetch(jsonResponse(200, { success: true, message: 'Patronage refund saved.', data: { amount: 700 } }))
    await saveMemberDistribution('patronage', 2025, 42, { allMembersTotal: '1000000', memberTotal: '20000.50' })
    expect(requestOf(fetchMock)).toMatchObject({ url: '/api/distributions/patronage/2025/members/42', method: 'PUT', body: { allMembersTotal: '1000000', memberTotal: '20000.50' } })
  })

  test('the total of all members alone, and deleting a member, use their own endpoints', async () => {
    const fetchMock = mockFetch(jsonResponse(200, { success: true }))
    await saveDistributionYear('dividends', 2025, '500000')
    await deleteMemberDistribution('dividends', 2025, 42)
    expect(requestOf(fetchMock, 0)).toMatchObject({ url: '/api/distributions/dividends/2025', method: 'PUT', body: { allMembersTotal: '500000' } })
    expect(requestOf(fetchMock, 1)).toMatchObject({ url: '/api/distributions/dividends/2025/members/42', method: 'DELETE' })
  })

  test("the server's reason is shown when a save is refused", async () => {
    mockFetch(jsonResponse(400, { message: "This member's total cannot be more than the total of all members." }))
    await expect(saveMemberDistribution('patronage', 2025, 42, { allMembersTotal: '10', memberTotal: '20' })).rejects.toMatchObject({ status: 400, message: "This member's total cannot be more than the total of all members." })
  })

  test('the quick search looks through every member not archived', async () => {
    const fetchMock = mockFetch(jsonResponse(200, { success: true, data: [] }))
    await searchDistributionMembers('  dela cruz ')
    expect(requestOf(fetchMock).url).toBe('/api/members?search=dela+cruz&status=all&limit=8&page=1')
  })

  test('a member reads their own', async () => {
    const fetchMock = mockFetch(jsonResponse(200, { success: true, data: [{ kind: 'patronage', year: 2025, amount: 700 }] }))
    await expect(fetchMyDistributions()).resolves.toHaveLength(1)
    expect(requestOf(fetchMock).url).toBe('/api/distributions/me')
  })
})
