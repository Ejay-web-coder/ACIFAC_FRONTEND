import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, Plus, PhilippinePeso, Clock, CheckCircle, AlertCircle, X, Eye, AlertTriangle, Receipt, XCircle, ClipboardList, IdCard, PenLine, RefreshCcw, Tags, ScanQrCode } from 'lucide-react';
import { ScanMemberDialog } from '../../app/components/idcard/ScanMemberDialog';
import type { ScannedMember } from '../../app/services/idCardApi';
import { EmptyState, Pagination as Pager, StatCard, StatusBadge } from '../../app/components/common/UiKit';
import { UserRole } from '../../app/App';
import { toast } from 'sonner';
import { createAdminLoan, fetchAdminLoanRequests, fetchAdminLoans, fetchAdminPayments, fetchCurrentUser, fetchMemberLoanHistory, loanIdPath, loanSignaturePath, recordAdminLoanPayment, reviewAdminLoanRequest, type AdminLoan, type AdminLoanRequest, type AdminPayment, type LoanApplicationIds, type LoanIdDocuments, type LoanIdHolder, type LoanSummary, type Pagination } from '../../app/services/authApi';
import { openProtectedFile } from '../../lib/api';
import { addDateOnlyDays, dateOnlyToday, formatDate, formatDateTime } from '../../utils/dateTime';
import { useLiveRefresh } from '../../lib/liveUpdates';
import { useOperationYear } from '../../lib/operationYear';
import { LoanApplicationModal, type LoanApplicationPayload } from '../../app/components/LoanApplicationForm';
import { RestructureLoanModal } from '../components/RestructureLoanModal';
import { LoanHistoryModal } from '../../app/components/LoanHistoryModal';
import { FarmInputPricesModal } from '../components/FarmInputPricesModal';
import { LoanPaymentsList } from '../components/LoanPaymentsList';
import { LoanRequestFormModal } from '../components/LoanRequestFormModal';
import { LoanReceiptModal } from '../components/LoanReceiptModal';
import { PaymentReceiptModal } from '../components/receipt/PaymentReceiptModal';
import { loanPaymentReceipt, type PaymentReceipt } from '../components/receipt/paymentReceipt';
import { usePagination } from '../../app/components/common/usePagination';
import type { Member } from './MembershipManagement';
import { interestRateLabel, penaltyOn, splitPayment } from '../../lib/loanPolicy';
import { LatePenaltyNotice } from '../../app/components/LatePenaltyNotice';
import { RecordedLoanProceeds, recordedRelease } from '../../app/components/LoanProceeds';

type Loan = AdminLoan;
type Payment = AdminPayment;
type LoanRequest = AdminLoanRequest;

const peso = (value: number) => `₱${value.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const memberPhotoPath = (member: Member) => `/api/members/${member.id}/documents/photo`;

const ID_LABELS: Record<LoanIdHolder, string> = { borrower: 'Borrower\'s ID', coMaker: 'Co-maker\'s ID' };
const openLoanId = (kind: 'loans' | 'loan-requests', id: number, holder: LoanIdHolder) => {
  openProtectedFile(loanIdPath(kind, id, holder)).catch((error: Error) => toast.error('Unable to open the ID', { description: error.message }));
};
// The decision on an application, as the office form words it.
const REQUEST_STATUS: Record<LoanRequest['status'], { label: string; tone: string }> = {
  pending: { label: 'For Evaluation', tone: 'bg-amber-50 text-amber-800 ring-amber-200' },
  approved: { label: 'Approved', tone: 'bg-green-50 text-green-800 ring-green-200' },
  declined: { label: 'Disapproved', tone: 'bg-red-50 text-red-700 ring-red-200' },
};
const hasIds = (documents?: LoanIdDocuments) => Boolean(documents && Object.keys(documents).length);
const openLoanSignature = (kind: 'loans' | 'loan-requests', id: number) => {
  openProtectedFile(loanSignaturePath(kind, id)).catch((error: Error) => toast.error('Unable to open the signature', { description: error.message }));
};

// The borrower's and co-maker's valid IDs that came with an application: what AI
// read, anything it flagged, and the file itself.
function LoanIdSummary({ requestId, documents }: { requestId: number; documents: LoanIdDocuments }) {
  return (
    <div className="mt-3 grid gap-2 lg:grid-cols-2">
      {(['borrower', 'coMaker'] as const).map((holder) => {
        const document = documents[holder];
        if (!document) return <p key={holder} className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">{ID_LABELS[holder]}: not submitted</p>;
        const reading = document.reading || {};
        const flagged = (document.checks || []).filter((check) => check.status !== 'pass');
        const summary = [reading.idType, reading.name, typeof reading.signatureCount === 'number' ? `${reading.signatureCount} of 3 signatures` : null].filter(Boolean).join(' · ');
        return (
          <div key={holder} className={`rounded-xl border p-3 text-xs ${flagged.length ? 'border-amber-200 bg-amber-50' : 'border-green-200 bg-green-50'}`}>
            <div className="flex items-start justify-between gap-2">
              <p className="min-w-0 text-gray-800"><IdCard className="mr-1 inline h-4 w-4 align-[-3px]" /><span className="font-semibold">{ID_LABELS[holder]}:</span> {summary || 'not read by AI'}</p>
              <button type="button" onClick={() => openLoanId('loan-requests', requestId, holder)} className="inline-flex shrink-0 items-center gap-1 font-semibold text-blue-700 hover:underline"><Eye className="h-3.5 w-3.5" />View</button>
            </div>
            {flagged.length ? flagged.map((check) => <p key={check.id} className={`mt-1 ${check.status === 'fail' ? 'text-red-800' : 'text-amber-900'}`}>{check.label}: {check.message}</p>)
              : <p className="mt-1 text-green-800">AI checked the ID: it belongs to the {holder === 'coMaker' ? 'co-maker' : 'borrower'}.</p>}
          </div>
        );
      })}
    </div>
  );
}

interface LoansPaymentsProps {
  userRole: UserRole;
}

export function LoansPayments({ userRole }: LoansPaymentsProps) {
  const [loans, setLoans] = useState<Loan[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loanRequests, setLoanRequests] = useState<LoanRequest[]>([]);
  // The dashboard links here with ?tab=requests or ?status=overdue.
  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState<'loans' | 'payments' | 'requests'>(() => {
    const tab = searchParams.get('tab');
    return tab === 'payments' || tab === 'requests' ? tab : 'loans';
  });
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | 'active' | 'paid' | 'overdue'>(() => {
    const status = searchParams.get('status');
    return status === 'active' || status === 'paid' || status === 'overdue' ? status : 'all';
  });
  // Loan Requests tab: by decision, newest or oldest first, a page at a time.
  const [requestStatus, setRequestStatus] = useState<'all' | LoanRequest['status']>('all');
  const [requestOrder, setRequestOrder] = useState<'newest' | 'oldest'>('newest');
  const requestSearch = searchTerm.trim().toLowerCase();
  const shownRequests = loanRequests
    .filter((request) => requestStatus === 'all' || request.status === requestStatus)
    .filter((request) => !requestSearch || [request.memberName, request.id, request.memberNumber].some((value) => String(value ?? '').toLowerCase().includes(requestSearch)))
    .sort((a, b) => (new Date(a.submittedAt).getTime() - new Date(b.submittedAt).getTime()) * (requestOrder === 'newest' ? -1 : 1));
  const requestPages = usePagination(shownRequests, { resetKey: `${requestStatus}|${requestOrder}|${requestSearch}` });
  const [showAddLoanModal, setShowAddLoanModal] = useState(false);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [selectedLoanForPayment, setSelectedLoanForPayment] = useState<Loan | null>(null);
  // The open loan being given a new schedule.
  const [restructuringLoan, setRestructuringLoan] = useState<Loan | null>(null);
  // The member whose loan summary and payment history is open.
  const [historyMember, setHistoryMember] = useState<{ id: number; name: string } | null>(null);
  const [showFarmInputs, setShowFarmInputs] = useState(false);
  // The loan whose details and payments are open (View); it follows the reloaded list.
  const [viewingLoanId, setViewingLoanId] = useState<number | null>(null);
  // The loan application whose form is open (View), to approve or decline from it.
  const [viewingRequestId, setViewingRequestId] = useState<number | null>(null);
  const viewingRequest = viewingRequestId === null ? null : loanRequests.find((row) => row.id === viewingRequestId) ?? null;
  const viewingLoan = viewingLoanId === null ? null : loans.find((row) => row.databaseId === viewingLoanId) ?? null;
  const memberLink = (id: number | null | undefined, name: string, className: string) => id
    ? <button type="button" onClick={() => setHistoryMember({ id, name })} className={`${className} text-left hover:text-green-700 hover:underline`} title="Loan summary and payment history">{name}</button>
    : <span className={className}>{name}</span>;
  // The fully paid loan whose receipt is open.
  const [receiptLoan, setReceiptLoan] = useState<Loan | null>(null);
  // The receipt of one payment that is open (any payment, not only a paid-off loan's).
  const [paymentReceipt, setPaymentReceipt] = useState<PaymentReceipt | null>(null);
  const [paymentData, setPaymentData] = useState({
    amount: '',
    paymentDate: dateOnlyToday()
  });
  const [summary, setSummary] = useState<LoanSummary | null>(null);
  const year = useOperationYear();
  const [loanPagination, setLoanPagination] = useState<Pagination | null>(null);
  const [paymentPagination, setPaymentPagination] = useState<Pagination | null>(null);
  // Loans and payments are paged on the server; each page replaces the last.
  const [loanPage, setLoanPage] = useState(1);
  const [paymentPage, setPaymentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [isSubmittingPayment, setIsSubmittingPayment] = useState(false);
  // Search and status filters run on the server; totals come from the whole table.
  const filteredLoans = loans;
  const filteredPayments = payments;
  const totalActive = summary?.activeLoans ?? 0;
  const totalDisbursed = summary?.totalDisbursed ?? 0;
  const totalOutstanding = summary?.totalOutstanding ?? 0;
  const totalCollected = summary?.totalCollected ?? 0;

  const canEdit = userRole === 'admin';
  // Shown as "Evaluated / Approved by" on the New Loan form and on a member's application.
  const [approverName, setApproverName] = useState('');
  useEffect(() => {
    if (!(showAddLoanModal || viewingRequestId !== null) || approverName) return;
    fetchCurrentUser().then(({ user }) => setApproverName(user?.display_name || user?.full_name || user?.username || 'Administrator')).catch(() => setApproverName('Administrator'));
  }, [showAddLoanModal, viewingRequestId, approverName]);

  const loadData = useCallback(async () => {
    try {
      const search = searchTerm.trim();
      // The operation year (Settings > Annual Book): the year's loans and payments; unpaid loans carry over.
      const [loanData, paymentData, requestData] = await Promise.all([
        fetchAdminLoans({ page: loanPage, limit: pageSize, search, status: filterStatus === 'all' ? undefined : filterStatus, year }),
        fetchAdminPayments({ page: paymentPage, limit: pageSize, search, year }),
        // Every application, pending first, so the decided ones show their status too.
        fetchAdminLoanRequests({ limit: 100 }),
      ]);
      setLoans(loanData.loans);
      setSummary(loanData.summary);
      setLoanPagination(loanData.pagination);
      setPayments(paymentData.payments);
      setPaymentPagination(paymentData.pagination);
      setLoanRequests(requestData.requests);
    } catch (error) {
      toast.error('Unable to load loan data', { description: (error as Error).message });
    }
  }, [searchTerm, filterStatus, loanPage, paymentPage, pageSize, year]);

  useEffect(() => { setLoanPage(1); setPaymentPage(1); }, [searchTerm, filterStatus, pageSize, year]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadData(); }, 250);
    return () => window.clearTimeout(timer);
  }, [loadData]);

  useLiveRefresh(['loans', 'loan_payments', 'loan_requests'], () => { void loadData(); });

  // reason: why it was declined (Decline window), or what is being evaluated (For Evaluation window).
  const updateLoanRequestStatus = async (request: LoanRequest, status: 'approved' | 'declined' | 'evaluation', reason?: string) => {
    try {
      await reviewAdminLoanRequest(Number(request.id), status, reason);
      setViewingRequestId(null);
      void loadData();
      toast.success(status === 'approved' ? 'Loan request approved' : status === 'declined' ? 'Loan request declined' : 'Kept for evaluation', {
        description: status === 'evaluation' ? `${request.memberName}'s request #${request.id} stays pending with your note.` : `${request.memberName}'s request #${request.id} was ${status}.`
      });
    } catch (error) {
      toast.error('Unable to review loan request', { description: (error as Error).message });
    }
  };

  const handleAgriculturalApplication = async (application: LoanApplicationPayload, ids: LoanApplicationIds) => {
    const { loan } = await createAdminLoan(application, ids);
    setShowAddLoanModal(false);
    void loadData();
    toast.success('Loan approved successfully', { description: `${loan.id} has been created using server-verified amounts.` });
  };

  const handleRecordPayment = (loan: Loan) => {
    setSelectedLoanForPayment(loan);
    // A single-payment loan defaults to what settles it today, the balance and any
    // late penalty (a part may be paid); otherwise to what is due on the next
    // installment (never more than the balance).
    const suggested = loan.repayment === 'single' ? loan.amountDueNow : Math.min(loan.nextAmountDue ?? loan.monthlyPayment, loan.balance);
    setPaymentData({
      amount: suggested.toFixed(2),
      // Payments are recorded any day and time; dated today unless changed.
      paymentDate: dateOnlyToday()
    });
    setShowPaymentModal(true);
  };

  // Scan ID to pay: the scanned member's open loan gets the Record Payment form.
  // A member has one open loan at a time; with none, their loan history opens,
  // and with more (left from before that rule) the list shows them to choose.
  const [scanning, setScanning] = useState(false);
  const closeScanner = useCallback(() => setScanning(false), []);
  const payScannedMember = async (member: ScannedMember) => {
    const history = await fetchMemberLoanHistory(member.id);
    const open = history.loans.filter((loan) => loan.status !== 'paid');
    setScanning(false);
    if (open.length === 1) { handleRecordPayment(open[0]); return; }
    if (!open.length) {
      toast.info(`${member.name} has no loan to pay`, { description: 'Their loans and payments are shown instead.' });
      setHistoryMember({ id: member.id, name: member.name });
      return;
    }
    setActiveTab('loans');
    setFilterStatus('all');
    setSearchTerm(member.memberNumber || member.name);
    toast.info(`${member.name} has ${open.length} open loans`, { description: 'Open the one being paid and use Record Payment.' });
  };

  const handlePaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLoanForPayment || isSubmittingPayment) return;

    const paymentAmount = paymentData.amount.trim();
    setIsSubmittingPayment(true);
    try {
      const { payment } = await recordAdminLoanPayment(selectedLoanForPayment.databaseId, { amount: paymentAmount, paymentDate: paymentData.paymentDate });
      void loadData();
      setShowPaymentModal(false);
      setSelectedLoanForPayment(null);
      setPaymentData({ amount: '', paymentDate: '' });
      toast.success('Payment recorded successfully!', { description: `${peso(payment.amount)} applied to ${selectedLoanForPayment.memberName}'s loan${payment.penaltyPaid > 0 ? ` (${peso(payment.penaltyPaid)} to the late penalty)` : ''}. Remaining balance: ${peso(payment.remainingBalance)}.` });
    } catch (error) {
      toast.error('Unable to record payment', { description: (error as Error).message });
    } finally {
      setIsSubmittingPayment(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-7xl space-y-4 sm:space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-gray-600">Track loan disbursements and payment collections</p>
        {canEdit && (
          <div className="flex flex-col gap-2 sm:flex-row">
            <button type="button" onClick={() => setShowFarmInputs(true)}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-green-600 bg-white px-4 text-sm font-semibold text-green-700 hover:bg-green-50 sm:w-auto">
              <Tags className="h-4 w-4" />
              Farm Input Prices
            </button>
            <button
              onClick={() => setShowAddLoanModal(true)}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-green-600 px-4 text-sm font-semibold text-white shadow-sm hover:bg-green-700 sm:w-auto"
            >
              <Plus className="h-4 w-4" />
              New Loan
            </button>
          </div>
        )}
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <StatCard label="Active Loans" value={totalActive} icon={PhilippinePeso} tone="dark" />
        <StatCard label={`Loans Released ${year} (with interest)`} value={`₱${totalDisbursed.toLocaleString()}`} icon={CheckCircle} />
        <StatCard label="Total Balance" value={`₱${totalOutstanding.toLocaleString()}`} icon={Clock} tone="soft" />
        <StatCard label={`Collected (${year})`} value={`₱${totalCollected.toLocaleString()}`} icon={PhilippinePeso} />
      </div>

      {/* Tabs */}
      <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-[var(--shadow-card)]">
        <div className="border-b border-gray-100 p-3 sm:p-4">
          <div className="no-scrollbar flex gap-1 overflow-x-auto rounded-xl bg-gray-100 p-1" role="tablist" aria-label="Loan views">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'loans'}
              onClick={() => setActiveTab('loans')}
              className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors ${
                activeTab === 'loans'
                  ? 'bg-white text-green-800 shadow-sm ring-1 ring-gray-200'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              Loans
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'payments'}
              onClick={() => setActiveTab('payments')}
              className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors ${
                activeTab === 'payments'
                  ? 'bg-white text-green-800 shadow-sm ring-1 ring-gray-200'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              Payment History
            </button>
            {canEdit && (
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'requests'}
                onClick={() => setActiveTab('requests')}
                className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors ${
                activeTab === 'requests'
                  ? 'bg-white text-green-800 shadow-sm ring-1 ring-gray-200'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
              >
                Loan Requests
                {loanRequests.some(request => request.status === 'pending') && (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
                    {loanRequests.filter(request => request.status === 'pending').length}
                  </span>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Filters */}
        <div className="border-b border-gray-100 px-3 pb-3 sm:px-4 sm:pb-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:gap-3">
            <label className="relative block flex-1">
              <span className="sr-only">Search loans</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-400" />
              <input
                type="search"
                placeholder="Search by name or loan ID..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="h-11 w-full rounded-xl border border-gray-300 bg-white pl-10 pr-4 text-sm"
              />
            </label>
            {canEdit && activeTab !== 'requests' && (
              // The member at the counter: their ID card opens the payment form of their loan.
              <button type="button" onClick={() => setScanning(true)} className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-green-600 bg-white px-4 text-sm font-semibold text-green-700 hover:bg-green-50">
                <ScanQrCode className="h-4 w-4" />Scan ID to pay
              </button>
            )}
            {activeTab === 'loans' && (
              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value as any)}
                aria-label="Filter loans by status"
                className="h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm sm:w-44"
              >
                <option value="all">All Status</option>
                <option value="active">Active</option>
                <option value="paid">Paid</option>
                <option value="overdue">Overdue</option>
              </select>
            )}
            {activeTab === 'requests' && (
              <>
                <select value={requestStatus} onChange={(e) => setRequestStatus(e.target.value as typeof requestStatus)} aria-label="Filter loan requests by status"
                  className="h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm sm:w-44">
                  <option value="all">All Status</option>
                  <option value="pending">For Evaluation</option>
                  <option value="approved">Approved</option>
                  <option value="declined">Disapproved</option>
                </select>
                <select value={requestOrder} onChange={(e) => setRequestOrder(e.target.value as typeof requestOrder)} aria-label="Sort loan requests by date"
                  className="h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm sm:w-48">
                  <option value="newest">Newest to oldest</option>
                  <option value="oldest">Oldest to newest</option>
                </select>
              </>
            )}
          </div>
        </div>

        {/* Content */}
        <div className="p-3 sm:p-4 lg:p-5">
          {activeTab === 'loans' ? (
            <div className="space-y-4">
              {filteredLoans.map((loan) => (
                <div key={loan.id} className="flex flex-col gap-3 rounded-2xl border border-gray-200 bg-white p-4 hover:border-green-200 hover:bg-green-50/20 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <h3>{memberLink(loan.memberDatabaseId, loan.memberName, 'break-words font-bold text-gray-900')}</h3>
                    <p className="mt-0.5 font-mono text-xs text-gray-500">{loan.id}</p>
                    {loan.dateApproved && <p className="mt-0.5 text-sm text-gray-500">Approved {formatDate(loan.dateApproved)}</p>}
                    {/* Paid and overdue loans say so; no next-payment reminder for the others. */}
                    {(loan.status === 'paid' || !loan.nextPaymentDate || loan.status === 'overdue') && (
                    <p className={`mt-0.5 flex items-center gap-1.5 text-sm ${loan.status === 'overdue' ? 'text-red-700' : 'text-gray-500'}`}>
                      {loan.status === 'overdue' ? <AlertTriangle className="h-4 w-4 shrink-0" /> : <CheckCircle className="h-4 w-4 shrink-0" />}
                      {loan.status === 'paid' || !loan.nextPaymentDate
                        ? 'Fully paid'
                        : `Overdue: ${peso(loan.overdueAmount)} since ${formatDate(loan.nextPaymentDate)}`}
                    </p>
                    )}
                    {/* The late penalty: running, or the grace period's last day. */}
                    {loan.status === 'overdue' && loan.penaltyPerDay > 0 && (
                      <p className="mt-0.5 text-xs font-medium text-red-700">
                        {loan.penaltyDays > 0
                          ? `Late penalty ${peso(loan.penaltyDue)} (${loan.penaltyDays} day${loan.penaltyDays === 1 ? '' : 's'}) · due now ${peso(loan.amountDueNow)}`
                          : `Grace period until ${formatDate(loan.graceEndsOn)}, then ${peso(loan.penaltyPerDay)} a day`}
                      </p>
                    )}
                  </div>
                  <div className="flex w-full shrink-0 gap-2 sm:w-auto">
                    {loan.status === 'paid' && (
                      <button type="button" onClick={() => setReceiptLoan(loan)}
                        className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-green-600 px-4 text-sm font-semibold text-white shadow-sm hover:bg-green-700 sm:flex-none">
                        <Receipt className="h-4 w-4" />Receipt
                      </button>
                    )}
                    <button type="button" onClick={() => setViewingLoanId(loan.databaseId)}
                      className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-green-600 bg-white px-4 text-sm font-semibold text-green-700 hover:bg-green-50 sm:flex-none">
                      <Eye className="h-4 w-4" />View
                    </button>
                  </div>
                </div>
              ))}
              {filteredLoans.length === 0 && <EmptyState icon={PhilippinePeso} title={searchTerm || filterStatus !== 'all' ? 'No loans match your filters' : 'No loans yet'} message={searchTerm || filterStatus !== 'all' ? 'Try a different search or status.' : 'Loans will appear here once they are released to members.'} />}
              {loanPagination && <Pager page={loanPagination.page} totalPages={loanPagination.totalPages} total={loanPagination.total} pageSize={pageSize} onPageChange={setLoanPage} onPageSizeChange={setPageSize} label="loans" />}
            </div>
          ) : activeTab === 'payments' ? (
            <div>
              <ul className="space-y-3 md:hidden">
                {filteredPayments.map((payment) => (
                  <li key={payment.id} className="rounded-2xl border border-gray-200 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate">{memberLink(payment.memberDatabaseId, payment.memberName, 'font-semibold text-gray-900')}</p>
                        <p className="text-xs text-gray-500">{payment.id} · {formatDate(payment.paymentDate)}</p>
                      </div>
                      <p className="shrink-0 text-lg font-bold tabular-nums text-gray-900">₱{payment.amount.toLocaleString()}</p>
                    </div>
                    <dl className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-gray-50 p-3 text-xs">
                      <div><dt className="text-gray-500">Principal</dt><dd className="font-medium tabular-nums text-gray-900">₱{payment.principalPaid.toLocaleString()}</dd></div>
                      <div><dt className="text-gray-500">Interest</dt><dd className="font-medium tabular-nums text-gray-900">₱{payment.interestPaid.toLocaleString()}</dd></div>
                      <div><dt className="text-gray-500">Balance</dt><dd className="font-medium tabular-nums text-gray-900">₱{payment.remainingBalance.toLocaleString()}</dd></div>
                    </dl>
                    {payment.penaltyPaid > 0 && <p className="mt-2 text-xs text-red-700">Late penalty: <span className="font-medium tabular-nums">{peso(payment.penaltyPaid)}</span> of this payment</p>}
                    <button type="button" onClick={() => setPaymentReceipt(loanPaymentReceipt(payment))} className="mt-3 inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-green-600 px-3 text-sm font-semibold text-green-700 hover:bg-green-50">
                      <Receipt className="h-4 w-4" />Receipt
                    </button>
                  </li>
                ))}
              </ul>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[760px] text-sm">
                <thead className="bg-gray-50/80">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">Payment ID</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">Member</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">Date</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">Amount</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">Principal</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">Interest</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">Penalty</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">Balance</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">Recorded by</th>
                    <th className="px-4 py-3"><span className="sr-only">Receipt</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredPayments.map((payment) => (
                    <tr key={payment.id} className="hover:bg-green-50/40">
                      <td className="px-4 py-3 text-sm text-gray-900">{payment.id}</td>
                      <td className="px-4 py-3 text-sm">{memberLink(payment.memberDatabaseId, payment.memberName, 'text-gray-900')}</td>
                      <td className="px-4 py-3 text-sm text-gray-600">{formatDate(payment.paymentDate)}</td>
                      <td className="px-4 py-3 text-sm font-medium text-gray-900">₱{payment.amount.toLocaleString()}</td>
                      <td className="px-4 py-3 text-sm text-gray-600">₱{payment.principalPaid.toLocaleString()}</td>
                      <td className="px-4 py-3 text-sm text-gray-600">₱{payment.interestPaid.toLocaleString()}</td>
                      <td className={`px-4 py-3 text-sm ${payment.penaltyPaid > 0 ? 'font-medium text-red-700' : 'text-gray-400'}`}>₱{payment.penaltyPaid.toLocaleString()}</td>
                      <td className="px-4 py-3 text-sm text-gray-900">₱{payment.remainingBalance.toLocaleString()}</td>
                      <td className="px-4 py-3 text-sm text-gray-600">{payment.recordedBy || '-'}</td>
                      <td className="px-4 py-3 text-right">
                        <button type="button" onClick={() => setPaymentReceipt(loanPaymentReceipt(payment))} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold text-green-700 hover:bg-green-50" aria-label={`Receipt of payment ${payment.id}`}>
                          <Receipt className="h-4 w-4" />Receipt
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
              {filteredPayments.length === 0 && <EmptyState icon={Receipt} title="No payments recorded yet" message="Recorded loan payments and their receipts will appear here." />}
              {paymentPagination && <Pager page={paymentPagination.page} totalPages={paymentPagination.totalPages} total={paymentPagination.total} pageSize={pageSize} onPageChange={setPaymentPage} onPageSizeChange={setPageSize} label="payments" />}
            </div>
          ) : (
            <div className="space-y-3">
              {requestPages.pageItems.map(request => (
                <div key={request.id} className="flex flex-col gap-3 rounded-2xl border border-gray-200 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-bold text-gray-900">{request.memberName}</h3>
                      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${REQUEST_STATUS[request.status].tone}`}>{REQUEST_STATUS[request.status].label}</span>
                      <span className="rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium capitalize text-gray-700">{request.loanType}</span>
                      {request.status === 'pending' && request.openLoanNumber && <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 ring-1 ring-amber-200"><RefreshCcw className="h-3.5 w-3.5" aria-hidden="true" />Has open loan {request.openLoanNumber}</span>}
                    </div>
                    <p className="mt-1 text-sm text-gray-700">{peso(request.amount)} · Application {request.id} · Submitted {formatDateTime(request.submittedAt)}{request.status !== 'pending' && request.reviewedAt ? ` · ${REQUEST_STATUS[request.status].label} ${formatDateTime(request.reviewedAt)}` : ''}</p>
                    {request.status === 'pending' && request.evaluationNotes && (
                      <p className="mt-1 line-clamp-2 text-sm text-amber-900" title={request.evaluationNotes}><span className="font-semibold">Evaluating:</span> {request.evaluationNotes}</p>
                    )}
                  </div>
                  <button type="button" onClick={() => setViewingRequestId(request.id)}
                    className="inline-flex min-h-11 w-full shrink-0 items-center justify-center gap-2 rounded-xl border border-green-600 bg-white px-4 text-sm font-semibold text-green-700 hover:bg-green-50 sm:w-auto">
                    <Eye className="h-4 w-4" />View
                  </button>
                </div>
              ))}
              {shownRequests.length === 0 && (
                <div className="rounded-2xl border border-dashed border-gray-300">{loanRequests.length
                  ? <EmptyState icon={ClipboardList} title="No loan requests match your filters" message="Try a different search or status." compact />
                  : <EmptyState icon={ClipboardList} title="No loan requests yet" message="Loan applications will appear here when members submit them." compact />}</div>
              )}
              {shownRequests.length > 0 && <Pager page={requestPages.page} totalPages={requestPages.totalPages} total={requestPages.total} pageSize={requestPages.pageSize} onPageChange={requestPages.setPage} onPageSizeChange={requestPages.setPageSize} label="loan requests" />}
            </div>
          )}
        </div>
      </div>

      {/* Add Loan Modal */}
      {showAddLoanModal && (
        <LoanApplicationModal
          title="New Loan"
          allowMemberLookup
          showBlankForm
          approvedBy={approverName || 'Administrator'}
          photoPath={memberPhotoPath}
          submitLabel="Approve and release loan"
          onCancel={() => setShowAddLoanModal(false)}
          onSubmit={handleAgriculturalApplication}
        />
      )}
      {/* Payment Recording Modal */}
      {showPaymentModal && selectedLoanForPayment && (() => {
        const loan = selectedLoanForPayment;
        // The late penalty on the payment date (the server's rule): it is paid first.
        const penalty = penaltyOn(loan, paymentData.paymentDate);
        const totalDue = Math.round((loan.balance + penalty.due) * 100) / 100;
        const split = splitPayment(Number(paymentData.amount) || 0, penalty.due, loan.balance);
        return (
        <div className="acf-modal fixed inset-0 bg-gray-900/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg max-w-md w-full max-h-[92vh] overflow-y-auto">
            <div className="p-6 border-b border-gray-200">
              <h2 className="text-xl font-bold text-gray-900">Record Payment</h2>
              <p className="text-sm text-gray-600 mt-2">
                {loan.memberName} - {loan.id}
              </p>
            </div>
            <form onSubmit={handlePaymentSubmit}>
              <div className="p-6 space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Current Balance
                  </label>
                  <p className="text-2xl font-bold text-gray-900">
                    ₱{loan.balance.toLocaleString()}
                  </p>
                </div>
                {penalty.due > 0 && (
                  <dl className="space-y-1 rounded-xl bg-red-50 p-3 text-sm text-red-900 ring-1 ring-red-100">
                    <div className="flex justify-between gap-3">
                      <dt>Late penalty on {formatDate(paymentData.paymentDate)} ({penalty.days} day{penalty.days === 1 ? '' : 's'} × {peso(loan.penaltyPerDay)}{loan.penaltyPaid > 0 ? `, less ${peso(loan.penaltyPaid)} paid` : ''})</dt>
                      <dd className="shrink-0 font-semibold tabular-nums">{peso(penalty.due)}</dd>
                    </div>
                    <div className="flex justify-between gap-3 border-t border-red-200 pt-1 font-bold"><dt>Total due</dt><dd className="tabular-nums">{peso(totalDue)}</dd></div>
                  </dl>
                )}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Payment Amount *
                  </label>
                  <input
                    type="number"
                    required
                    min="0.01"
                    max={totalDue}
                    step="0.01"
                    value={paymentData.amount}
                    onChange={(e) => setPaymentData({ ...paymentData, amount: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl focus:ring-2 focus:ring-green-500 focus:border-transparent"
                    placeholder="0"
                  />
                  {loan.repayment === 'single' && <p className="mt-1 text-xs text-gray-500">The whole balance is due by {formatDate(loan.dueDate)}; a part of it may be paid now. Once 80% is paid, the loan can be restructured into a new one.{loan.penaltyPerDay > 0 && loan.graceEndsOn ? ` After the grace period (until ${formatDate(loan.graceEndsOn)}), ${peso(loan.penaltyPerDay)} is added each day until it is paid in full; a payment pays that penalty first.` : ''}</p>}
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Payment Date *
                  </label>
                  <input
                    type="date"
                    required
                    max={dateOnlyToday()}
                    value={paymentData.paymentDate}
                    onChange={(e) => setPaymentData({ ...paymentData, paymentDate: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl focus:ring-2 focus:ring-green-500 focus:border-transparent"
                  />
                </div>
                {paymentData.amount && (
                  <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
                    {split.penalty > 0 && (
                      <p className="text-sm text-blue-900">
                        {peso(split.penalty)} to the late penalty, {peso(split.loan)} to the loan
                        {split.penalty < penalty.due ? `; ${peso(Math.round((penalty.due - split.penalty) * 100) / 100)} of the penalty stays due` : ''}
                      </p>
                    )}
                    <p className="text-sm text-blue-900">
                      New balance: <span className="font-bold">{peso(split.newBalance)}</span>
                    </p>
                  </div>
                )}
              </div>
              <div className="p-6 border-t border-gray-200 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowPaymentModal(false);
                    setSelectedLoanForPayment(null);
                  }}
                  className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingPayment}
                  className="px-4 py-2 bg-green-600 text-white rounded-xl hover:bg-green-700 font-medium disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isSubmittingPayment ? 'Saving...' : 'Record Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
        );
      })()}

      {restructuringLoan && (
        <RestructureLoanModal loan={restructuringLoan} onClose={() => setRestructuringLoan(null)} onDone={() => { setRestructuringLoan(null); void loadData(); }} />
      )}
      {viewingRequest && (
        <LoanRequestFormModal request={viewingRequest}
          idSummary={hasIds(viewingRequest.idDocuments) ? <LoanIdSummary requestId={viewingRequest.id} documents={viewingRequest.idDocuments!} /> : undefined}
          onViewSignature={() => openLoanSignature('loan-requests', viewingRequest.id)}
          reviewerName={approverName}
          onDecide={(status, reason) => updateLoanRequestStatus(viewingRequest, status, reason)}
          onClose={() => setViewingRequestId(null)} />
      )}
      {viewingLoan && (() => {
        const loan = viewingLoan;
        return (
          <div className="acf-modal fixed inset-0 z-50 flex items-center justify-center bg-gray-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby="loan-view-title">
            <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
              <div className="flex items-start justify-between gap-3 border-b border-gray-200 px-6 py-4">
                <div className="min-w-0">
                  <h2 id="loan-view-title" className="text-xl font-bold text-gray-900">Loan Details</h2>
                  <p className="mt-1 text-sm text-gray-600">{loan.memberName} · {loan.id}</p>
                </div>
                <button type="button" onClick={() => setViewingLoanId(null)} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label="Close"><X className="h-5 w-5" /></button>
              </div>
              <div className="flex-1 overflow-y-auto px-6 py-5">
                <div className="flex flex-wrap items-center gap-2 sm:gap-3 mb-2">
                  <h3>{memberLink(loan.memberDatabaseId, loan.memberName, 'break-words font-bold text-gray-900')}</h3>
                  <StatusBadge status={loan.status} />
                  <span className="rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium capitalize text-gray-700">
                    {loan.loanType}
                  </span>
                  {loan.restructureCount > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 ring-1 ring-amber-200" title={`Last restructured on ${formatDate(loan.lastRestructuredOn)}`}>
                      <RefreshCcw className="h-3.5 w-3.5" aria-hidden="true" />Restructured{loan.restructureCount > 1 ? ` ×${loan.restructureCount}` : ''}
                    </span>
                  )}
                </div>
                <p className="text-sm text-gray-600 mb-3">Loan ID: {loan.id}
                  {hasIds(loan.idDocuments) && (['borrower', 'coMaker'] as const).filter((holder) => loan.idDocuments?.[holder]).map((holder) => (
                    <button key={holder} type="button" onClick={() => openLoanId('loans', loan.databaseId, holder)} className="ml-3 inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline"><IdCard className="h-3.5 w-3.5" />{ID_LABELS[holder]}</button>
                  ))}
                  {loan.borrowerSignature && <button type="button" onClick={() => openLoanSignature('loans', loan.databaseId)} className="ml-3 inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline"><PenLine className="h-3.5 w-3.5" />Borrower&apos;s signature</button>}
                </p>
                {loan.renewedFromLoan && (
                  <p className="-mt-2 mb-3 text-xs text-amber-800">Restructured from {loan.renewedFromLoan}: {peso(loan.renewalDeduction ?? 0)} still owed on it was deducted{recordedRelease(loan) ? ' from the proceeds' : `; ${peso(loan.netProceeds ?? 0)} released`}.</p>
                )}
                {recordedRelease(loan) && <div className="mb-3"><RecordedLoanProceeds loan={loan} /></div>}
                <div className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl bg-gray-50 p-3 sm:grid-cols-3 lg:grid-cols-5">
                  <div>
                    <p className="text-xs text-gray-500">Loan Amount</p>
                    <p className="text-sm font-medium text-gray-900">{peso(loan.amount)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500">Total Repayment</p>
                    <p className="text-sm font-medium text-green-700">{peso(loan.totalAmount)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500">Balance</p>
                    <p className="text-sm font-medium text-gray-900">{peso(loan.balance)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500">Interest Rate</p>
                    <p className="text-sm font-medium text-gray-900">{interestRateLabel(loan.interestRate, loan.term)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500">{loan.repayment === 'single' ? 'Due at end of term' : 'Monthly Payment'}</p>
                    <p className="text-sm font-medium text-gray-900">{peso(loan.monthlyPayment)}</p>
                  </div>
                </div>
                {loan.status === 'overdue' && loan.nextPaymentDate && (
                  <div className="mt-3 flex items-start gap-2 rounded-xl bg-red-50 p-3 ring-1 ring-red-100">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                    <p className="text-sm text-red-800">
                      {`Overdue: ${peso(loan.overdueAmount)} across ${loan.overdueInstallments} installment${loan.overdueInstallments === 1 ? '' : 's'}. Oldest unpaid installment was due on ${formatDate(loan.nextPaymentDate)}.`}
                    </p>
                  </div>
                )}
                <LatePenaltyNotice loan={loan} className="mt-3" />

                <h3 className="mt-5 text-sm font-bold uppercase tracking-wide text-gray-700">Payments</h3>
                <div className="mt-2"><LoanPaymentsList loanId={loan.databaseId} version={loan} onReceipt={(payment) => setPaymentReceipt(loanPaymentReceipt(payment))} /></div>
              </div>
              <div className="flex flex-wrap justify-end gap-2 border-t border-gray-200 px-6 py-4">
                {canEdit && loan.status !== 'paid' && (<>
                  <button type="button" onClick={() => { setViewingLoanId(null); setRestructuringLoan(loan); }}
                    className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-amber-300 bg-white px-4 text-sm font-semibold text-amber-800 hover:bg-amber-50">
                    <RefreshCcw className="h-4 w-4" />Restructure
                  </button>
                  <button type="button" onClick={() => { setViewingLoanId(null); handleRecordPayment(loan); }}
                    className="inline-flex min-h-11 items-center justify-center rounded-xl bg-green-600 px-4 text-sm font-semibold text-white shadow-sm hover:bg-green-700">
                    Record Payment
                  </button>
                </>)}
                <button type="button" onClick={() => setViewingLoanId(null)} className="rounded-xl bg-gray-100 px-4 text-sm font-medium text-gray-700 hover:bg-gray-200">Close</button>
              </div>
            </div>
          </div>
        );
      })()}
      {showFarmInputs && <FarmInputPricesModal onClose={() => setShowFarmInputs(false)} />}
      {scanning && (
        <ScanMemberDialog title="Loan payment: scan member ID" hint="The payment form of their loan opens." onClose={closeScanner} onFound={payScannedMember} />
      )}
      {historyMember && <LoanHistoryModal memberId={historyMember.id} memberName={historyMember.name} onClose={() => setHistoryMember(null)} />}
      {receiptLoan && <LoanReceiptModal loan={receiptLoan} onClose={() => setReceiptLoan(null)} />}
      {paymentReceipt && <PaymentReceiptModal receipt={paymentReceipt} onClose={() => setPaymentReceipt(null)} />}
    </div>
  );
}
