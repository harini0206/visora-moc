import { useEffect, useState } from 'react';

import { getBaseUrl, setBaseUrl } from './config/apiConfig.js';
import { visoraApi } from './services/apiClient.js';
import {
  enqueuePendingAction,
  flushPendingQueue,
  loadPendingQueue,
} from './services/offlineSync.js';

export default function App() {
  const [baseUrlInput, setBaseUrlInput] = useState(() => getBaseUrl());
  const [health, setHealth] = useState(null);
  const [visitors, setVisitors] = useState([]);
  const [summary, setSummary] = useState({
    totalVisitors: 0,
    currentlyInside: 0,
    checkedOut: 0,
    pendingApprovals: 0,
  });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const [visitorName, setVisitorName] = useState('');
  const [phone, setPhone] = useState('');
  const [residentName, setResidentName] = useState('');
  const [flatNumber, setFlatNumber] = useState('');
  const [purpose, setPurpose] = useState('guest');
  const [entryDate, setEntryDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [visitorNotes, setVisitorNotes] = useState('');
  const [visitorStatusMsg, setVisitorStatusMsg] = useState(null);

  const [historyQuery, setHistoryQuery] = useState('');
  const [historyStatus, setHistoryStatus] = useState('');
  const [historyFromDate, setHistoryFromDate] = useState('');
  const [historyToDate, setHistoryToDate] = useState('');
  const [selectedVisitor, setSelectedVisitor] = useState(null);

  const [qrInput, setQrInput] = useState('');
  const [qrStatus, setQrStatus] = useState(null);

  const [notifications, setNotifications] = useState([]);
  const [notifPerm, setNotifPerm] = useState(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return window.Notification.permission;
  });
  const [notifError, setNotifError] = useState('');

  const [secPassCode, setSecPassCode] = useState('');
  const [secVerifyStatus, setSecVerifyStatus] = useState(null);
  const [secTitle, setSecTitle] = useState('');
  const [secDesc, setSecDesc] = useState('');
  const [secSeverity, setSecSeverity] = useState('medium');
  const [secReportStatus, setSecReportStatus] = useState(null);
  const [securityLogs, setSecurityLogs] = useState([]);

  const [fbCategory, setFbCategory] = useState('complaint');
  const [fbTitle, setFbTitle] = useState('');
  const [fbDesc, setFbDesc] = useState('');
  const [fbStatusMsg, setFbStatusMsg] = useState(null);
  const [feedbackList, setFeedbackList] = useState([]);

  const [sosType, setSosType] = useState('security');
  const [sosFlat, setSosFlat] = useState('');
  const [sosMessage, setSosMessage] = useState('');
  const [sosConfirmed, setSosConfirmed] = useState(false);
  const [sosStatusMsg, setSosStatusMsg] = useState(null);
  const [sosAlerts, setSosAlerts] = useState([]);
  const [sosContacts, setSosContacts] = useState([]);

  const [parkingSummary, setParkingSummary] = useState({
    total: 0,
    available: 0,
    occupied: 0,
    reserved: 0,
  });
  const [parkingSlots, setParkingSlots] = useState([]);
  const [parkingStatusMsg, setParkingStatusMsg] = useState(null);

  const [reportPeriod, setReportPeriod] = useState('daily');
  const [reportQuery, setReportQuery] = useState('');
  const [visitorReport, setVisitorReport] = useState(null);

  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );
  const [pendingSyncCount, setPendingSyncCount] = useState(() => loadPendingQueue().length);
  const [syncMessage, setSyncMessage] = useState('');

  const [acctName, setAcctName] = useState('');
  const [acctEmail, setAcctEmail] = useState('');
  const [acctPhone, setAcctPhone] = useState('');
  const [acctPassword, setAcctPassword] = useState('');
  const [acctRole, setAcctRole] = useState('resident');
  const [acctStatus, setAcctStatus] = useState(null);
  const [acctSubmitting, setAcctSubmitting] = useState(false);

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginStatus, setLoginStatus] = useState(null);
  const [loginSubmitting, setLoginSubmitting] = useState(false);
  const [authSession, setAuthSession] = useState(null);

  const [resetEmail, setResetEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetStatus, setResetStatus] = useState(null);

  async function refreshVisitors(overrides = {}) {
    setLoading(true);
    setError('');
    try {
      const q = overrides.q !== undefined ? overrides.q : historyQuery;
      const status = overrides.status !== undefined ? overrides.status : historyStatus;
      const fromDate = overrides.fromDate !== undefined ? overrides.fromDate : historyFromDate;
      const toDate = overrides.toDate !== undefined ? overrides.toDate : historyToDate;

      const [listData, summaryData, notifData, fbData, sosData, parkData, reportData] =
        await Promise.all([
          visoraApi.listVisitors({ q, status, fromDate, toDate }),
          visoraApi.getDashboardSummary(),
          visoraApi.listNotifications().catch((notifErr) => {
            setNotifError(`Notification sync failed: ${notifErr.message}`);
            return { notifications: [] };
          }),
          visoraApi.listFeedback().catch(() => ({ feedback: [] })),
          visoraApi.listSosAlerts().catch(() => ({ alerts: [], contacts: [] })),
          visoraApi.listParkingSlots().catch(() => ({ summary: null, slots: [] })),
          visoraApi
            .getVisitorReport({ period: reportPeriod, q: reportQuery })
            .catch(() => ({ report: null })),
        ]);
      setVisitors(listData.visitors || []);
      if (summaryData?.summary) {
        setSummary(summaryData.summary);
      }
      if (notifData?.notifications) {
        setNotifications(notifData.notifications);
      }
      if (fbData?.feedback) {
        setFeedbackList(fbData.feedback);
      }
      if (sosData?.alerts) {
        setSosAlerts(sosData.alerts);
      }
      if (sosData?.contacts) {
        setSosContacts(sosData.contacts);
      }
      if (parkData?.summary) {
        setParkingSummary(parkData.summary);
      }
      if (parkData?.slots) {
        setParkingSlots(parkData.slots);
      }
      if (reportData?.report) {
        setVisitorReport(reportData.report);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleTestConnection() {
    setError('');
    try {
      setBaseUrl(baseUrlInput);
      const result = await visoraApi.testConnection();
      setHealth(result);
      if (result.ok) {
        await refreshVisitors();
      }
    } catch (err) {
      setHealth({ ok: false, message: err.message });
    }
  }

  async function handleCreateVisitor(e) {
    e.preventDefault();
    setError('');
    setVisitorStatusMsg(null);

    const digits = phone.replace(/[\s\-()+]/g, '');
    if (visitorName.trim().length < 2) {
      setVisitorStatusMsg({ ok: false, message: 'Visitor name must be at least 2 characters.' });
      return;
    }
    if (!/^\d{10,15}$/.test(digits)) {
      setVisitorStatusMsg({ ok: false, message: 'Phone number must be 10 to 15 digits.' });
      return;
    }
    if (residentName.trim().length < 2 || !flatNumber.trim()) {
      setVisitorStatusMsg({ ok: false, message: 'Enter resident name and flat number.' });
      return;
    }

    try {
      const res = await visoraApi.createVisitor(
        {
          visitorName: visitorName.trim(),
          phone: phone.trim(),
          residentName: residentName.trim(),
          flatNumber: flatNumber.trim(),
          purpose,
          entryDate,
          notes: visitorNotes.trim(),
          checkInNow: authSession?.user?.role === 'security_guard' || authSession?.user?.role === 'admin',
        },
        { token: authSession?.token },
      );
      setVisitorStatusMsg({
        ok: true,
        message: `${res.message || 'Visitor entry saved.'} (${res.visitor.passCode})`,
      });
      setVisitorName('');
      setPhone('');
      setResidentName('');
      setFlatNumber('');
      setVisitorNotes('');
      await refreshVisitors();
    } catch (err) {
      if (err?.retryable || err?.statusCode === 503) {
        setIsOffline(true);
        const q = enqueuePendingAction('createVisitor', {
          body: {
            visitorName: visitorName.trim(),
            phone: phone.trim(),
            residentName: residentName.trim(),
            flatNumber: flatNumber.trim(),
            purpose,
            entryDate,
            notes: visitorNotes.trim(),
            checkInNow:
              authSession?.user?.role === 'security_guard' || authSession?.user?.role === 'admin',
          },
          token: authSession?.token,
        });
        setPendingSyncCount(q.length);
        setVisitorStatusMsg({
          ok: true,
          message: 'Saved offline. Will sync automatically when connection returns.',
        });
        return;
      }
      setVisitorStatusMsg({ ok: false, message: err.message });
    }
  }

  async function handleCreateAccount(e) {
    e.preventDefault();
    setAcctStatus(null);

    const cleanPhone = acctPhone.replace(/[\s\-()+]/g, '');
    if (!/^\d{10,15}$/.test(cleanPhone)) {
      setAcctStatus({ ok: false, message: 'Phone number must be 10 to 15 digits.' });
      return;
    }
    if (acctPassword.length < 8 || !/[A-Za-z]/.test(acctPassword) || !/\d/.test(acctPassword)) {
      setAcctStatus({
        ok: false,
        message: 'Password must be at least 8 characters with a letter and a number.',
      });
      return;
    }

    setAcctSubmitting(true);
    try {
      const res = await visoraApi.registerAccount({
        name: acctName.trim(),
        email: acctEmail.trim(),
        phone: acctPhone.trim(),
        password: acctPassword,
        role: acctRole,
      });
      setAcctStatus({ ok: true, message: res.message || 'Account created successfully.' });
      setAcctName('');
      setAcctEmail('');
      setAcctPhone('');
      setAcctPassword('');
    } catch (err) {
      setAcctStatus({ ok: false, message: err.message });
    } finally {
      setAcctSubmitting(false);
    }
  }

  async function handleLogin(e) {
    e.preventDefault();
    setLoginStatus(null);
    setLoginSubmitting(true);
    try {
      const res = await visoraApi.loginAccount({
        email: loginEmail.trim(),
        password: loginPassword,
      });
      setAuthSession({ token: res.token, user: res.user });
      setLoginStatus({ ok: true, message: `Welcome back, ${res.user.name}!` });
      setLoginPassword('');
    } catch (err) {
      setLoginStatus({ ok: false, message: err.message });
    } finally {
      setLoginSubmitting(false);
    }
  }

  async function handleForgotPassword(e) {
    e.preventDefault();
    setResetStatus(null);
    try {
      const res = await visoraApi.requestPasswordReset(resetEmail.trim());
      if (res.devPreviewToken) {
        setResetToken(res.devPreviewToken);
      }
      setResetStatus({ ok: true, message: res.message });
    } catch (err) {
      setResetStatus({ ok: false, message: err.message });
    }
  }

  async function handleVerifyQr(e) {
    e.preventDefault();
    setQrStatus(null);
    try {
      const res = await visoraApi.verifyQrPass(qrInput.trim(), { token: authSession?.token });
      setQrStatus({ ok: true, message: res.message });
      setQrInput('');
      await refreshVisitors();
    } catch (err) {
      setQrStatus({ ok: false, message: err.message });
    }
  }

  async function handleRequestNotifPermission() {
    setNotifError('');
    try {
      if (typeof window === 'undefined' || !('Notification' in window)) {
        setNotifPerm('unsupported');
        setNotifError('Browser notifications are not supported here. Alerts remain visible in-app.');
        return;
      }
      const res = await window.Notification.requestPermission();
      setNotifPerm(res);
      if (res === 'denied') {
        setNotifError('Notification permission denied. Alerts remain visible in-app.');
      }
    } catch {
      setNotifError('Unable to request notification permission safely.');
    }
  }

  async function refreshSecurityLogs(tokenOverride) {
    const tok = tokenOverride || authSession?.token;
    if (!tok) return;
    try {
      const data = await visoraApi.listSecurityLogs(tok);
      setSecurityLogs(data.logs || []);
    } catch {
      // Ignore if role lacks permission
    }
  }

  async function handleSecurityVerify(e) {
    e.preventDefault();
    setSecVerifyStatus(null);
    try {
      const res = await visoraApi.verifyVisitorGate(
        { passCode: secPassCode.trim() },
        authSession?.token,
      );
      setSecVerifyStatus({ ok: true, message: res.message });
      setSecPassCode('');
      await refreshSecurityLogs();
    } catch (err) {
      setSecVerifyStatus({ ok: false, message: err.message });
    }
  }

  async function handleSuspiciousReport(e) {
    e.preventDefault();
    setSecReportStatus(null);
    try {
      const res = await visoraApi.reportSuspiciousActivity(
        { title: secTitle.trim(), description: secDesc.trim(), severity: secSeverity },
        authSession?.token,
      );
      setSecReportStatus({
        ok: true,
        message: `${res.message} (${res.report.reportedBy})`,
      });
      setSecTitle('');
      setSecDesc('');
      await refreshSecurityLogs();
    } catch (err) {
      setSecReportStatus({ ok: false, message: err.message });
    }
  }

  async function handleFeedbackSubmit(e) {
    e.preventDefault();
    setFbStatusMsg(null);
    try {
      const res = await visoraApi.submitFeedback(
        { category: fbCategory, title: fbTitle.trim(), description: fbDesc.trim() },
        authSession?.token,
      );
      setFbStatusMsg({ ok: true, message: res.message });
      setFbTitle('');
      setFbDesc('');
      await refreshVisitors();
    } catch (err) {
      setFbStatusMsg({ ok: false, message: err.message });
    }
  }

  async function handleTriggerSos(e) {
    e.preventDefault();
    setSosStatusMsg(null);
    if (!sosConfirmed) {
      setSosStatusMsg({
        ok: false,
        message: 'Check the confirmation box to prevent accidental SOS alerts.',
      });
      return;
    }
    if (!window.confirm(`Confirm sending ${sosType.toUpperCase()} Emergency SOS?`)) {
      return;
    }
    try {
      const res = await visoraApi.triggerSosAlert(
        {
          type: sosType,
          flatNumber: sosFlat.trim(),
          message: sosMessage.trim(),
          confirmedByUser: true,
        },
        authSession?.token,
      );
      setSosStatusMsg({ ok: true, message: res.message });
      setSosFlat('');
      setSosMessage('');
      setSosConfirmed(false);
      await refreshVisitors();
    } catch (err) {
      setSosStatusMsg({ ok: false, message: err.message });
    }
  }

  async function handleResetPassword(e) {
    e.preventDefault();
    setResetStatus(null);
    try {
      const res = await visoraApi.resetPassword({
        email: resetEmail.trim(),
        token: resetToken.trim(),
        newPassword: resetNewPassword,
      });
      setResetStatus({ ok: true, message: res.message });
      setResetToken('');
      setResetNewPassword('');
    } catch (err) {
      setResetStatus({ ok: false, message: err.message });
    }
  }

  async function handleVerifyQr(e) {
    e.preventDefault();
    setQrStatus(null);
    try {
      const res = await visoraApi.verifyQrPass(qrInput.trim(), { token: authSession?.token });
      setQrStatus({ ok: true, message: res.message });
      setQrInput('');
      await refreshVisitors();
    } catch (err) {
      setQrStatus({ ok: false, message: err.message });
    }
  }

  async function handleRequestNotifPermission() {
    setNotifError('');
    try {
      if (typeof window === 'undefined' || !('Notification' in window)) {
        setNotifPerm('unsupported');
        setNotifError('Browser notifications are not supported here. Alerts remain visible in-app.');
        return;
      }
      const res = await window.Notification.requestPermission();
      setNotifPerm(res);
      if (res === 'denied') {
        setNotifError('Notification permission denied. Alerts remain visible in-app.');
      }
    } catch {
      setNotifError('Unable to request notification permission safely.');
    }
  }

  async function refreshSecurityLogs(tokenOverride) {
    const tok = tokenOverride || authSession?.token;
    if (!tok) return;
    try {
      const data = await visoraApi.listSecurityLogs(tok);
      setSecurityLogs(data.logs || []);
    } catch {
      // Ignore if role lacks permission
    }
  }

  async function handleSecurityVerify(e) {
    e.preventDefault();
    setSecVerifyStatus(null);
    try {
      const res = await visoraApi.verifyVisitorGate(
        { passCode: secPassCode.trim() },
        authSession?.token,
      );
      setSecVerifyStatus({ ok: true, message: res.message });
      setSecPassCode('');
      await refreshSecurityLogs();
    } catch (err) {
      setSecVerifyStatus({ ok: false, message: err.message });
    }
  }

  async function handleSuspiciousReport(e) {
    e.preventDefault();
    setSecReportStatus(null);
    try {
      const res = await visoraApi.reportSuspiciousActivity(
        { title: secTitle.trim(), description: secDesc.trim(), severity: secSeverity },
        authSession?.token,
      );
      setSecReportStatus({
        ok: true,
        message: `${res.message} (${res.report.reportedBy})`,
      });
      setSecTitle('');
      setSecDesc('');
      await refreshSecurityLogs();
    } catch (err) {
      setSecReportStatus({ ok: false, message: err.message });
    }
  }

  async function handleFeedbackSubmit(e) {
    e.preventDefault();
    setFbStatusMsg(null);
    try {
      const res = await visoraApi.submitFeedback(
        { category: fbCategory, title: fbTitle.trim(), description: fbDesc.trim() },
        authSession?.token,
      );
      setFbStatusMsg({ ok: true, message: res.message });
      setFbTitle('');
      setFbDesc('');
      await refreshVisitors();
    } catch (err) {
      setFbStatusMsg({ ok: false, message: err.message });
    }
  }

  async function handleTriggerSos(e) {
    e.preventDefault();
    setSosStatusMsg(null);
    if (!sosConfirmed) {
      setSosStatusMsg({
        ok: false,
        message: 'Check the confirmation box to prevent accidental SOS alerts.',
      });
      return;
    }
    if (!window.confirm(`Confirm sending ${sosType.toUpperCase()} Emergency SOS?`)) {
      return;
    }
    try {
      const res = await visoraApi.triggerSosAlert(
        {
          type: sosType,
          flatNumber: sosFlat.trim(),
          message: sosMessage.trim(),
          confirmedByUser: true,
        },
        authSession?.token,
      );
      setSosStatusMsg({ ok: true, message: res.message });
      setSosFlat('');
      setSosMessage('');
      setSosConfirmed(false);
      await refreshVisitors();
    } catch (err) {
      setSosStatusMsg({ ok: false, message: err.message });
    }
  }

  async function handleReconnectAndSync() {
    setSyncMessage('Checking connection...');
    const result = await visoraApi.testConnection();
    setHealth(result);
    if (!result.ok) {
      setIsOffline(true);
      setSyncMessage(`Offline: ${result.message}`);
      return;
    }
    setIsOffline(false);
    const flush = await flushPendingQueue(visoraApi);
    setPendingSyncCount(flush.remaining);
    if (flush.synced > 0) {
      setSyncMessage(`Synchronized ${flush.synced} pending change(s).`);
    } else if (flush.error) {
      setSyncMessage(`Sync paused: ${flush.error}`);
    } else {
      setSyncMessage('Connected and up to date.');
    }
    await refreshVisitors();
  }

  useEffect(() => {
    handleTestConnection();
    const onOnline = () => {
      handleReconnectAndSync();
    };
    const onOffline = () => {
      setIsOffline(true);
      setSyncMessage('Network offline. Changes will be queued safely.');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return (
    <div className="container">
      <div className="hero">
        <h1 style={{ margin: '0 0 6px' }}>Visora Neighbourhood</h1>
        <p style={{ margin: 0, opacity: 0.9 }}>
          Smart Gate &amp; Visitor Management — Blue, Purple &amp; White Web Portal
        </p>
      </div>

      {(isOffline || pendingSyncCount > 0 || syncMessage) && (
        <div
          className="card"
          style={{
            background: isOffline ? '#fef2f2' : '#eef2ff',
            borderColor: isOffline ? '#fecaca' : '#c7d2fe',
          }}
        >
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <strong style={{ color: isOffline ? '#b91c1c' : '#3730a3' }}>
              {isOffline ? 'Offline Mode' : 'Network Recovery'} • Pending Sync: {pendingSyncCount}
              {syncMessage ? ` • ${syncMessage}` : ''}
            </strong>
            <button type="button" onClick={handleReconnectAndSync}>
              Retry &amp; Sync
            </button>
          </div>
        </div>
      )}

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Total Visitors</div>
          <div className="kpi-value">{summary.totalVisitors}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Currently Inside</div>
          <div className="kpi-value">{summary.currentlyInside}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Checked Out</div>
          <div className="kpi-value">{summary.checkedOut}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Pending Approvals</div>
          <div className="kpi-value" style={{ color: 'var(--purple)' }}>
            {summary.pendingApprovals}
          </div>
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Backend API Connection</h3>
        <div className="row">
          <input
            style={{ flex: 1, minWidth: 240 }}
            value={baseUrlInput}
            onChange={(e) => setBaseUrlInput(e.target.value)}
            placeholder="http://localhost:4000"
          />
          <button type="button" onClick={handleTestConnection}>
            Test Connection
          </button>
          <button type="button" className="secondary" onClick={refreshVisitors}>
            Refresh Log
          </button>
        </div>
        {health && (
          <p className={health.ok ? 'status-ok' : 'status-err'} style={{ marginBottom: 0 }}>
            {health.message}
          </p>
        )}
        {error && <p className="status-err">{error}</p>}
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Create Account</h3>
        <form className="row" onSubmit={handleCreateAccount}>
          <input
            placeholder="Full Name"
            value={acctName}
            onChange={(e) => setAcctName(e.target.value)}
            minLength={2}
            required
          />
          <input
            type="email"
            placeholder="Email ID"
            value={acctEmail}
            onChange={(e) => setAcctEmail(e.target.value)}
            required
          />
          <input
            placeholder="Phone Number"
            value={acctPhone}
            onChange={(e) => setAcctPhone(e.target.value)}
            required
          />
          <input
            type="password"
            placeholder="Password (min 8 chars)"
            value={acctPassword}
            onChange={(e) => setAcctPassword(e.target.value)}
            minLength={8}
            required
          />
          <select value={acctRole} onChange={(e) => setAcctRole(e.target.value)}>
            <option value="resident">Resident</option>
            <option value="security_guard">Security Guard</option>
            <option value="admin">Admin</option>
          </select>
          <button type="submit" className="secondary" disabled={acctSubmitting}>
            {acctSubmitting ? 'Creating...' : 'Create Account'}
          </button>
        </form>
        {acctStatus && (
          <p className={acctStatus.ok ? 'status-ok' : 'status-err'} style={{ marginBottom: 0 }}>
            {acctStatus.message}
          </p>
        )}
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Sign In (JWT Auth)</h3>
        {authSession ? (
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span className="status-ok">
              Signed in as {authSession.user.name} ({authSession.user.email}) • Role:{' '}
              {authSession.user.role}
            </span>
            <button
              type="button"
              className="danger"
              onClick={() => {
                setAuthSession(null);
                setLoginStatus(null);
              }}
            >
              Sign Out
            </button>
          </div>
        ) : (
          <form className="row" onSubmit={handleLogin}>
            <input
              type="email"
              placeholder="Email ID"
              value={loginEmail}
              onChange={(e) => setLoginEmail(e.target.value)}
              required
            />
            <input
              type="password"
              placeholder="Password"
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              required
            />
            <button type="submit" disabled={loginSubmitting}>
              {loginSubmitting ? 'Signing In...' : 'Sign In'}
            </button>
          </form>
        )}
        {loginStatus && !authSession && (
          <p className={loginStatus.ok ? 'status-ok' : 'status-err'} style={{ marginBottom: 0 }}>
            {loginStatus.message}
          </p>
        )}
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Forgot &amp; Reset Password</h3>
        <form className="row" onSubmit={handleForgotPassword} style={{ marginBottom: 12 }}>
          <input
            type="email"
            placeholder="Registered Email ID"
            value={resetEmail}
            onChange={(e) => setResetEmail(e.target.value)}
            required
          />
          <button type="submit">Send Reset Instructions</button>
        </form>
        <form className="row" onSubmit={handleResetPassword}>
          <input
            placeholder="Reset Token"
            value={resetToken}
            onChange={(e) => setResetToken(e.target.value)}
            required
          />
          <input
            type="password"
            placeholder="New Password (min 8 chars)"
            value={resetNewPassword}
            onChange={(e) => setResetNewPassword(e.target.value)}
            minLength={8}
            required
          />
          <button type="submit" className="secondary">
            Reset Password
          </button>
        </form>
        {resetStatus && (
          <p className={resetStatus.ok ? 'status-ok' : 'status-err'} style={{ marginBottom: 0 }}>
            {resetStatus.message}
          </p>
        )}
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Register Visitor</h3>
        <form className="row" onSubmit={handleCreateVisitor}>
          <input
            placeholder="Visitor Name"
            value={visitorName}
            onChange={(e) => setVisitorName(e.target.value)}
            minLength={2}
            required
          />
          <input
            placeholder="Phone Number (10-15 digits)"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            required
          />
          <input
            placeholder="Resident Name"
            value={residentName}
            onChange={(e) => setResidentName(e.target.value)}
            minLength={2}
            required
          />
          <input
            placeholder="Flat (e.g. A-204)"
            value={flatNumber}
            onChange={(e) => setFlatNumber(e.target.value)}
            required
          />
          <select value={purpose} onChange={(e) => setPurpose(e.target.value)}>
            <option value="guest">Guest</option>
            <option value="delivery">Delivery</option>
            <option value="service">Service</option>
            <option value="cab">Cab</option>
          </select>
          <input
            type="date"
            value={entryDate}
            onChange={(e) => setEntryDate(e.target.value)}
            required
          />
          <input
            placeholder="Entry Notes (Optional)"
            value={visitorNotes}
            onChange={(e) => setVisitorNotes(e.target.value)}
          />
          <button type="submit">Generate Gate Pass</button>
        </form>
        {visitorStatusMsg && (
          <p className={visitorStatusMsg.ok ? 'status-ok' : 'status-err'} style={{ marginBottom: 0 }}>
            {visitorStatusMsg.message}
          </p>
        )}
      </div>

      {(authSession?.user?.role === 'security_guard' || authSession?.user?.role === 'admin') && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>QR Pass Verification</h3>
          <form className="row" onSubmit={handleVerifyQr}>
            <input
              style={{ flex: 1, minWidth: 220 }}
              placeholder="Scan or paste QR Token (VISQR-...)"
              value={qrInput}
              onChange={(e) => setQrInput(e.target.value)}
              required
            />
            <button type="submit">Verify &amp; Check In</button>
          </form>
          {qrStatus && (
            <p className={qrStatus.ok ? 'status-ok' : 'status-err'} style={{ marginBottom: 0 }}>
              {qrStatus.message}
            </p>
          )}
        </div>
      )}

      {(authSession?.user?.role === 'security_guard' || authSession?.user?.role === 'admin') && (
        <div className="card">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h3 style={{ margin: 0 }}>Security Guard Module</h3>
            <button type="button" onClick={() => refreshSecurityLogs()}>
              Load Audit Logs ({securityLogs.length})
            </button>
          </div>
          <form className="row" onSubmit={handleSecurityVerify} style={{ marginTop: 12 }}>
            <input
              placeholder="Verify Pass Code (VIS-...)"
              value={secPassCode}
              onChange={(e) => setSecPassCode(e.target.value)}
              required
            />
            <button type="submit">Verify Visitor</button>
          </form>
          {secVerifyStatus && (
            <p className={secVerifyStatus.ok ? 'status-ok' : 'status-err'}>
              {secVerifyStatus.message}
            </p>
          )}
          <form className="row" onSubmit={handleSuspiciousReport} style={{ marginTop: 12 }}>
            <input
              placeholder="Suspicious Activity Title"
              value={secTitle}
              onChange={(e) => setSecTitle(e.target.value)}
              required
            />
            <input
              placeholder="Description"
              value={secDesc}
              onChange={(e) => setSecDesc(e.target.value)}
              required
            />
            <select value={secSeverity} onChange={(e) => setSecSeverity(e.target.value)}>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
            <button type="submit" className="danger">
              Report Incident
            </button>
          </form>
          {secReportStatus && (
            <p className={secReportStatus.ok ? 'status-ok' : 'status-err'}>
              {secReportStatus.message}
            </p>
          )}
          {securityLogs.slice(0, 5).map((log) => (
            <div key={log.id} style={{ padding: '6px 0', fontSize: 13 }}>
              <strong>{log.action}</strong> — {log.details} • By {log.performedBy} ({log.timestamp})
            </div>
          ))}
        </div>
      )}

      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h3 style={{ margin: 0 }}>Notifications ({notifications.length})</h3>
          <div className="row">
            <span>Permission: {notifPerm}</span>
            <button type="button" onClick={handleRequestNotifPermission}>
              Enable Alerts
            </button>
          </div>
        </div>
        {notifError && <p className="status-err">{notifError}</p>}
        {notifications.slice(0, 5).map((n) => (
          <div
            key={n.id}
            className="row"
            style={{
              justifyContent: 'space-between',
              padding: '8px 0',
              borderBottom: '1px solid var(--border)',
            }}
          >
            <div>
              <strong>{n.title}</strong> ({n.status}) — {n.message}
              {n.error ? ` • ${n.error}` : ''}
            </div>
            {!n.read && (
              <button
                type="button"
                onClick={() =>
                  visoraApi
                    .markNotificationRead(n.id)
                    .then(() => refreshVisitors())
                    .catch((e) => setNotifError(e.message))
                }
              >
                Mark Read
              </button>
            )}
          </div>
        ))}
      </div>

      <div className="card" style={{ borderColor: '#fecaca' }}>
        <h3 style={{ marginTop: 0, color: '#b91c1c' }}>Emergency SOS &amp; Contacts</h3>
        <form className="row" onSubmit={handleTriggerSos} style={{ marginBottom: 12 }}>
          <select value={sosType} onChange={(e) => setSosType(e.target.value)}>
            <option value="security">Security Threat</option>
            <option value="medical">Medical</option>
            <option value="fire">Fire</option>
            <option value="other">Other</option>
          </select>
          <input
            placeholder="Flat / Location"
            value={sosFlat}
            onChange={(e) => setSosFlat(e.target.value)}
          />
          <input
            style={{ flex: 1, minWidth: 200 }}
            placeholder="Emergency note (optional)"
            value={sosMessage}
            onChange={(e) => setSosMessage(e.target.value)}
          />
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
            <input
              type="checkbox"
              checked={sosConfirmed}
              onChange={(e) => setSosConfirmed(e.target.checked)}
            />
            Confirm real emergency
          </label>
          <button type="submit" className="danger">
            Send SOS
          </button>
        </form>
        {sosStatusMsg && (
          <p className={sosStatusMsg.ok ? 'status-ok' : 'status-err'}>{sosStatusMsg.message}</p>
        )}
        {sosContacts.length > 0 && (
          <p style={{ fontSize: 13, color: 'var(--muted)' }}>
            24/7 Contacts: {sosContacts.map((c) => `${c.name} (${c.phone})`).join(' • ')}
          </p>
        )}
        {sosAlerts.slice(0, 5).map((a) => (
          <div
            key={a.id}
            className="row"
            style={{
              justifyContent: 'space-between',
              padding: '6px 0',
              borderBottom: '1px solid var(--border)',
            }}
          >
            <div>
              <strong>SOS [{a.type}]</strong> ({a.status}) — Flat {a.flatNumber || '—'} •{' '}
              {a.triggeredBy}
            </div>
            {(authSession?.user?.role === 'security_guard' ||
              authSession?.user?.role === 'admin') &&
              a.status !== 'resolved' && (
                <button
                  type="button"
                  onClick={() =>
                    visoraApi
                      .updateSosStatus(
                        a.id,
                        { status: a.status === 'active' ? 'acknowledged' : 'resolved' },
                        authSession.token,
                      )
                      .then(() => refreshVisitors())
                      .catch((err) => setSosStatusMsg({ ok: false, message: err.message }))
                  }
                >
                  {a.status === 'active' ? 'Acknowledge' : 'Resolve'}
                </button>
              )}
          </div>
        ))}
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Visitor Reports (Daily / Weekly / Monthly)</h3>
        <div className="row" style={{ marginBottom: 12 }}>
          <select value={reportPeriod} onChange={(e) => setReportPeriod(e.target.value)}>
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
          </select>
          <input
            placeholder="Search report..."
            value={reportQuery}
            onChange={(e) => setReportQuery(e.target.value)}
          />
          <button
            type="button"
            onClick={() =>
              visoraApi
                .getVisitorReport({ period: reportPeriod, q: reportQuery })
                .then((d) => setVisitorReport(d.report))
                .catch((err) => setError(err.message))
            }
          >
            Generate Report
          </button>
          <a
            href={visoraApi.getVisitorReportCsvUrl({ period: reportPeriod, q: reportQuery })}
            target="_blank"
            rel="noreferrer"
          >
            <button type="button" className="secondary">
              Export CSV
            </button>
          </a>
        </div>
        {visitorReport && (
          <div>
            <p style={{ fontSize: 13 }}>
              Total: <strong>{visitorReport.summary.totalVisitors}</strong> • Inside:{' '}
              <strong>{visitorReport.summary.currentlyInside}</strong> • Checked Out:{' '}
              <strong>{visitorReport.summary.checkedOut}</strong> • Avg Duration:{' '}
              <strong>{visitorReport.summary.averageDurationMinutes}m</strong>
            </p>
            {visitorReport.series.map((b) => (
              <div key={b.label} className="row" style={{ marginBottom: 6 }}>
                <span style={{ width: 110, fontSize: 12 }}>{b.label}</span>
                <div
                  style={{
                    height: 12,
                    width: `${Math.max(16, b.count * 24)}px`,
                    background: 'linear-gradient(90deg, var(--blue), var(--purple))',
                    borderRadius: 6,
                  }}
                />
                <span style={{ fontSize: 12, fontWeight: 700 }}>{b.count}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>
          Parking Management (Available: {parkingSummary.available} • Occupied:{' '}
          {parkingSummary.occupied} • Reserved: {parkingSummary.reserved})
        </h3>
        {parkingStatusMsg && (
          <p className={parkingStatusMsg.ok ? 'status-ok' : 'status-err'}>
            {parkingStatusMsg.message}
          </p>
        )}
        {parkingSlots.map((slot) => (
          <div
            key={slot.slotId}
            className="row"
            style={{
              justifyContent: 'space-between',
              padding: '8px 0',
              borderBottom: '1px solid var(--border)',
            }}
          >
            <div>
              <strong>
                {slot.slotId} ({slot.zone})
              </strong>{' '}
              — {slot.status}
              {slot.assignedFlat ? ` • Flat ${slot.assignedFlat}` : ''}
              {slot.vehicleNumber ? ` • ${slot.vehicleNumber}` : ''}
            </div>
            {authSession?.token && (
              <button
                type="button"
                onClick={() => {
                  const status =
                    window.prompt('Status (available, occupied, reserved):', slot.status) ||
                    slot.status;
                  const assignedFlat =
                    status === 'available'
                      ? ''
                      : window.prompt('Assigned Flat:', slot.assignedFlat || '') || '';
                  const vehicleNumber =
                    status === 'available'
                      ? ''
                      : window.prompt('Vehicle Number:', slot.vehicleNumber || '') || '';
                  visoraApi
                    .updateParkingSlot(
                      slot.slotId,
                      { status, assignedFlat, vehicleNumber },
                      authSession.token,
                    )
                    .then((res) => {
                      setParkingStatusMsg({ ok: true, message: res.message });
                      return refreshVisitors();
                    })
                    .catch((err) => setParkingStatusMsg({ ok: false, message: err.message }));
                }}
              >
                Update
              </button>
            )}
          </div>
        ))}
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Complaints &amp; Feedback ({feedbackList.length})</h3>
        <form className="row" onSubmit={handleFeedbackSubmit} style={{ marginBottom: 12 }}>
          <select value={fbCategory} onChange={(e) => setFbCategory(e.target.value)}>
            <option value="complaint">Complaint</option>
            <option value="suggestion">Suggestion</option>
            <option value="feedback">Feedback</option>
          </select>
          <input
            placeholder="Title"
            value={fbTitle}
            onChange={(e) => setFbTitle(e.target.value)}
            required
          />
          <input
            style={{ flex: 1, minWidth: 220 }}
            placeholder="Description"
            value={fbDesc}
            onChange={(e) => setFbDesc(e.target.value)}
            required
          />
          <button type="submit" className="secondary">
            Submit
          </button>
        </form>
        {fbStatusMsg && (
          <p className={fbStatusMsg.ok ? 'status-ok' : 'status-err'}>{fbStatusMsg.message}</p>
        )}
        {feedbackList.slice(0, 5).map((fb) => (
          <div
            key={fb.id}
            className="row"
            style={{
              justifyContent: 'space-between',
              padding: '8px 0',
              borderBottom: '1px solid var(--border)',
            }}
          >
            <div>
              <strong>
                [{fb.category}] {fb.title}
              </strong>{' '}
              ({fb.status}) — {fb.description}
              {fb.adminResponse ? ` • Admin: ${fb.adminResponse}` : ''}
            </div>
            {authSession?.user?.role === 'admin' && (
              <button
                type="button"
                onClick={() => {
                  const adminResponse = window.prompt('Admin response:', fb.adminResponse || '');
                  if (!adminResponse) return;
                  const status =
                    window.prompt('Status (open, in_progress, resolved, closed):', 'resolved') ||
                    'resolved';
                  visoraApi
                    .respondToFeedback(fb.id, { status, adminResponse }, authSession.token)
                    .then(() => refreshVisitors())
                    .catch((err) => setFbStatusMsg({ ok: false, message: err.message }));
                }}
              >
                Respond
              </button>
            )}
          </div>
        ))}
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>
          Visitor History ({visitors.length}) {loading ? '• Loading...' : ''}
        </h3>
        <div className="row" style={{ marginBottom: 14 }}>
          <input
            style={{ flex: 1, minWidth: 200 }}
            placeholder="Search name, resident, flat, phone, or VIS code..."
            value={historyQuery}
            onChange={(e) => setHistoryQuery(e.target.value)}
          />
          <select value={historyStatus} onChange={(e) => setHistoryStatus(e.target.value)}>
            <option value="">All Statuses</option>
            <option value="expected">Expected</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="checkedIn">Inside</option>
            <option value="checkedOut">Checked Out</option>
          </select>
          <input
            type="date"
            value={historyFromDate}
            onChange={(e) => setHistoryFromDate(e.target.value)}
            title="From Date"
          />
          <input
            type="date"
            value={historyToDate}
            onChange={(e) => setHistoryToDate(e.target.value)}
            title="To Date"
          />
          <button type="button" onClick={() => refreshVisitors()}>
            Apply Filters
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setHistoryQuery('');
              setHistoryStatus('');
              setHistoryFromDate('');
              setHistoryToDate('');
              refreshVisitors({ q: '', status: '', fromDate: '', toDate: '' });
            }}
          >
            Clear
          </button>
        </div>
        {selectedVisitor && (
          <div className="card" style={{ background: '#f8fafc', marginBottom: 12 }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <strong>
                Detail: {selectedVisitor.visitorName} ({selectedVisitor.passCode})
              </strong>
              <button type="button" onClick={() => setSelectedVisitor(null)}>
                Close
              </button>
            </div>
            <p style={{ margin: '8px 0 0', fontSize: 13 }}>
              Status: {selectedVisitor.status} • Resident: {selectedVisitor.residentName || '—'} (Flat{' '}
              {selectedVisitor.flatNumber}) • Phone: {selectedVisitor.phone} • Purpose:{' '}
              {selectedVisitor.purpose}
              {selectedVisitor.approvalRemarks ? ` • Remarks: ${selectedVisitor.approvalRemarks}` : ''}
              {selectedVisitor.visitDurationMinutes !== undefined
                ? ` • Duration: ${selectedVisitor.visitDurationMinutes}m`
                : ''}
            </p>
          </div>
        )}
        {visitors.map((v) => (
          <div
            key={v.id}
            className="row"
            style={{
              justifyContent: 'space-between',
              padding: '10px 0',
              borderBottom: '1px solid var(--border)',
            }}
          >
            <div>
              <strong>{v.visitorName}</strong> — Flat {v.flatNumber} ({v.passCode}) •{' '}
              <span>{v.status}</span>
              {v.qrToken ? ` • QR: ${v.qrToken}` : ''}
              {v.approvalRemarks ? ` • Remarks: ${v.approvalRemarks}` : ''}
              {v.status === 'checkedOut' && v.visitDurationMinutes !== undefined
                ? ` • Duration: ${v.visitDurationMinutes}m`
                : ''}
            </div>
            <div className="row">
              <button type="button" onClick={() => setSelectedVisitor(v)}>
                Details
              </button>
              {v.status === 'expected' &&
                (authSession?.user?.role === 'resident' ||
                  authSession?.user?.role === 'admin') && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const remarks = window.prompt('Optional approval remarks:', '') ?? '';
                        visoraApi
                          .approveVisitor(v.id, remarks, { token: authSession.token })
                          .then(refreshVisitors)
                          .catch((err) => setError(err.message));
                      }}
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      className="danger"
                      onClick={() => {
                        const remarks = window.prompt('Optional rejection remarks:', '') ?? '';
                        visoraApi
                          .rejectVisitor(v.id, remarks, { token: authSession.token })
                          .then(refreshVisitors)
                          .catch((err) => setError(err.message));
                      }}
                    >
                      Reject
                    </button>
                  </>
                )}
              {(v.status === 'expected' || v.status === 'approved') &&
                (authSession?.user?.role === 'security_guard' ||
                  authSession?.user?.role === 'admin') && (
                  <button
                    type="button"
                    onClick={() =>
                      visoraApi
                        .checkInVisitor(v.id, { token: authSession.token })
                        .then(refreshVisitors)
                        .catch((err) => setError(err.message))
                    }
                  >
                    Check In
                  </button>
                )}
              {v.status === 'checkedIn' &&
                (authSession?.user?.role === 'security_guard' ||
                  authSession?.user?.role === 'admin') && (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() =>
                      visoraApi
                        .checkOutVisitor(v.id, { token: authSession.token })
                        .then(refreshVisitors)
                        .catch((err) => setError(err.message))
                    }
                  >
                    Check Out
                  </button>
                )}
              {authSession?.user?.role === 'admin' && (
                <button
                  type="button"
                  className="danger"
                  onClick={() =>
                    visoraApi
                      .deleteVisitor(v.id, { token: authSession.token })
                      .then(refreshVisitors)
                      .catch((err) => setError(err.message))
                  }
                >
                  Delete
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
