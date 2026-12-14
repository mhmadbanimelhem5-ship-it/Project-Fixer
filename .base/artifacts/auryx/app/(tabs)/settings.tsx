import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Clipboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import Purchases from 'react-native-purchases';
import { useAuth as useClerkAuth, useUser } from '@clerk/expo';
import { GlassCard } from '@/components/GlassCard';
import { useAuth } from '@/contexts/AuthContext';
import { useVault } from '@/contexts/VaultContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { useTheme, ThemeColors, ThemeMode } from '@/contexts/ThemeContext';
import { ScreenGlow } from '@/components/shared/ScreenGlow';
import { getStealthMode, saveStealthMode } from '@/utils/stealthStore';
import { usePremiumGuard } from '@/hooks/usePremiumGuard';
import { setRecoveryEmail, verifyRecoveryOtp } from '@/utils/emailApi';
import { deleteAccountOnServer } from '@/utils/accountApi';

const RECOVERY_EMAIL_LOCAL_KEY = 'auryx_recovery_email_local';
const SUPPORT_EMAIL = 'support@getauryx.com';
const PRIVACY_URL = 'https://legal.getauryx.com';
const TERMS_URL = 'https://legal.getauryx.com/terms';

/* ─── Setting row ─── */
const SettingRow = React.memo(function SettingRow({
  icon, iconColor = '#D4AF37', title, subtitle,
  value, onPress, onToggle, isToggle = false, isDanger = false, showArrow = true,
}: {
  icon: string; iconColor?: string; title: string; subtitle?: string;
  value?: boolean; onPress?: () => void; onToggle?: (val: boolean) => void;
  isToggle?: boolean; isDanger?: boolean; showArrow?: boolean;
}) {
  const { colors: tc } = useTheme();
  const styles = useMemo(() => makeStyles(tc), [tc]);
  return (
    <TouchableOpacity
      style={styles.settingRow}
      onPress={onPress}
      activeOpacity={isToggle ? 1 : 0.7}
      disabled={isToggle && !onPress}
    >
      <View style={[styles.settingIcon, { backgroundColor: `${iconColor}20` }]}>
        <Feather name={icon as any} size={18} color={iconColor} />
      </View>
      <View style={styles.settingContent}>
        <Text style={[styles.settingTitle, isDanger && { color: tc.red }]}>{title}</Text>
        {subtitle && <Text style={styles.settingSubtitle}>{subtitle}</Text>}
      </View>
      {isToggle ? (
        <Switch
          value={value}
          onValueChange={onToggle}
          trackColor={{ false: tc.glass, true: `${iconColor}60` }}
          thumbColor={value ? iconColor : tc.textSecondary}
        />
      ) : showArrow ? (
        <Feather name="chevron-right" size={16} color={tc.textMuted} />
      ) : null}
    </TouchableOpacity>
  );
});

function SectionHeader({ title }: { title: string }) {
  const { colors: tc } = useTheme();
  const styles = useMemo(() => makeStyles(tc), [tc]);
  return <Text style={styles.sectionHeader}>{title}</Text>;
}

/* ─── Recovery Email Modal ─── */
function RecoveryEmailModal({
  visible, onClose, currentEmail, onVerified
}: {
  visible: boolean; onClose: () => void; currentEmail: string | null; onVerified: (email: string) => void;
}) {
  const { t } = useLanguage();
  const { colors: tc } = useTheme();
  const styles = useMemo(() => makeStyles(tc), [tc]);

  const [step, setStep] = useState<'input' | 'verify'>('input');
  const [email, setEmail] = useState(currentEmail || '');
  const [otp, setOtp] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (visible) {
      setStep('input');
      setEmail(currentEmail || '');
      setOtp('');
      setError('');
      setLoading(false);
    }
  }, [visible, currentEmail]);

  const handleSendOtp = async () => {
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError(t('recovery.invalidEmail'));
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await setRecoveryEmail(email);
      if (res.success) {
        setStep('verify');
      } else {
        setError(res.error || t('recovery.networkError'));
      }
    } catch {
      setError(t('recovery.networkError'));
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async () => {
    if (otp.length !== 6) {
      setError(t('recovery.invalidOtp'));
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await verifyRecoveryOtp(email, otp);
      if (res.success) {
        onVerified(email);
        onClose();
        if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        Alert.alert(t('recovery.successTitle'), t('recovery.successDesc'));
      } else {
        setError(res.error || t('recovery.invalidOtp'));
        setOtp('');
      }
    } catch {
      setError(t('recovery.networkError'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHandle} />
            <Text style={styles.modalTitle}>
              {step === 'input' ? t('recovery.enterEmail') : t('recovery.verifyOtpTitle')}
            </Text>
            <Text style={styles.modalSubtitle}>
              {step === 'input' ? t('recovery.subtitle') : t('recovery.verifyOtpDesc')}
            </Text>

            {step === 'input' ? (
              <TextInput
                style={styles.pinInput}
                placeholder={t('recovery.emailPlaceholder')}
                placeholderTextColor={tc.textMuted}
                value={email}
                onChangeText={(v) => { setEmail(v); setError(''); }}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={320}
              />
            ) : (
              <TextInput
                style={styles.pinInput}
                placeholder={t('recovery.otpPlaceholder')}
                placeholderTextColor={tc.textMuted}
                value={otp}
                onChangeText={(v) => { setOtp(v.replace(/[^0-9]/g, '')); setError(''); }}
                keyboardType="numeric"
                secureTextEntry
                maxLength={6}
                autoCorrect={false}
                autoComplete="off"
                spellCheck={false}
              />
            )}

            {error ? <Text style={styles.errorText}>{error}</Text> : null}

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancel} onPress={onClose}>
                <Text style={styles.modalCancelText}>{t('common.cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalConfirm} onPress={step === 'input' ? handleSendOtp : handleVerify} disabled={loading}>
                <LinearGradient colors={['#D4AF37', '#B8960C']} style={styles.modalConfirmGrad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}>
                  <Text style={styles.modalConfirmText}>
                    {loading ? t('common.loading') : step === 'input' ? t('recovery.sendOtp') : t('recovery.verify')}
                  </Text>
                </LinearGradient>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/* ─── Decoy PIN modal ─── */
function PinSetupModal({
  visible, title, subtitle, onConfirm, onCancel, minLen = 4,
}: {
  visible: boolean; title: string; subtitle: string;
  onConfirm: (pin: string) => void; onCancel: () => void; minLen?: number;
}) {
  const { t } = useLanguage();
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');

  const handleDone = () => {
    if (pin.length < minLen) { setError(t('settings.pinMinLengthError', { n: minLen })); return; }
    if (pin !== confirm) { setError(t('settings.pinMismatchError')); return; }
    setError('');
    onConfirm(pin);
    setPin(''); setConfirm('');
  };

  const handleCancel = () => {
    setPin(''); setConfirm(''); setError('');
    onCancel();
  };

  const { colors: tc } = useTheme();
  const styles = useMemo(() => makeStyles(tc), [tc]);
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onCancel}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalSheet}>
          <View style={styles.modalHandle} />
          <Text style={styles.modalTitle}>{title}</Text>
          <Text style={styles.modalSubtitle}>{subtitle}</Text>
          <TextInput
            style={styles.pinInput}
            placeholder={t('settings.pinPlaceholderNew')}
            placeholderTextColor={tc.textMuted}
            value={pin}
            onChangeText={setPin}
            keyboardType="numeric"
            secureTextEntry
            maxLength={8}
            autoCorrect={false}
            autoComplete="off"
            spellCheck={false}
          />
          <TextInput
            style={styles.pinInput}
            placeholder={t('settings.pinPlaceholderConfirm')}
            placeholderTextColor={tc.textMuted}
            value={confirm}
            onChangeText={setConfirm}
            keyboardType="numeric"
            secureTextEntry
            maxLength={8}
            autoCorrect={false}
            autoComplete="off"
            spellCheck={false}
          />
          {error ? <Text style={styles.errorText}>{error}</Text> : null}
          <View style={styles.modalActions}>
            <TouchableOpacity style={styles.modalCancel} onPress={handleCancel}>
              <Text style={styles.modalCancelText}>{t('common.cancel')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.modalConfirm} onPress={handleDone}>
              <LinearGradient colors={['#D4AF37', '#B8960C']} style={styles.modalConfirmGrad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}>
                <Text style={styles.modalConfirmText}>{t('settings.setPin')}</Text>
              </LinearGradient>
            </TouchableOpacity>
          </View>
        </View>
      </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/* ─── Change PIN modal ─── */
function ChangePinModal({
  visible, onClose, verifyPin, changePin,
}: {
  visible: boolean;
  onClose: () => void;
  verifyPin: (pin: string) => Promise<boolean>;
  changePin: (current: string, newPin: string) => Promise<boolean>;
}) {
  const { t } = useLanguage();
  const [step, setStep] = useState<'current' | 'new' | 'confirm'>('current');
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const reset = () => {
    setStep('current'); setCurrentPin(''); setNewPin('');
    setConfirmPin(''); setError(''); setLoading(false);
  };

  const handleClose = () => { reset(); onClose(); };

  const handleNext = async () => {
    setError('');
    if (step === 'current') {
      if (currentPin.length < 4) { setError(t('settings.changePinErrCurrent')); return; }
      setLoading(true);
      const ok = await verifyPin(currentPin);
      setLoading(false);
      if (!ok) { setError(t('settings.changePinErrIncorrect')); return; }
      setStep('new');
    } else if (step === 'new') {
      if (newPin.length < 4) { setError(t('settings.changePinErrMinLength')); return; }
      if (newPin === currentPin) { setError(t('settings.changePinErrSame')); return; }
      setStep('confirm');
    } else {
      if (confirmPin !== newPin) { setError(t('settings.changePinErrMismatch')); setConfirmPin(''); return; }
      setLoading(true);
      const ok = await changePin(currentPin, newPin);
      setLoading(false);
      if (!ok) {
        setError(t('settings.changePinErrGeneric'));
        reset();
      } else {
        if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        handleClose();
        Alert.alert(t('settings.changePinSuccessTitle'), t('settings.changePinSuccessMsg'));
      }
    }
  };

  const stepLabels = {
    current: {
      title: t('settings.changePinCurrentTitle'),
      subtitle: t('settings.changePinCurrentSub'),
      placeholder: t('settings.changePinCurrentPh'),
    },
    new: {
      title: t('settings.changePinNewTitle'),
      subtitle: t('settings.changePinNewSub'),
      placeholder: t('settings.changePinNewPh'),
    },
    confirm: {
      title: t('settings.changePinConfirmTitle'),
      subtitle: t('settings.changePinConfirmSub'),
      placeholder: t('settings.changePinConfirmPh'),
    },
  };
  const { title, subtitle, placeholder } = stepLabels[step];
  const currentValue = step === 'current' ? currentPin : step === 'new' ? newPin : confirmPin;
  const currentSetter = step === 'current' ? setCurrentPin : step === 'new' ? setNewPin : setConfirmPin;

  const { colors: tc } = useTheme();
  const styles = useMemo(() => makeStyles(tc), [tc]);
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalSheet}>
          <View style={styles.changePinHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.modalTitle}>{title}</Text>
              <Text style={styles.modalSubtitle}>{subtitle}</Text>
            </View>
            <View style={styles.changePinSteps}>
              {(['current', 'new', 'confirm'] as const).map((s, i) => (
                <View key={s} style={[
                  styles.changePinDot,
                  step === s && styles.changePinDotActive,
                  ((step === 'new' && i === 0) || (step === 'confirm' && i <= 1)) && styles.changePinDotDone,
                ]} />
              ))}
            </View>
          </View>

          <TextInput
            style={styles.pinInput}
            placeholder={placeholder}
            placeholderTextColor={tc.textMuted}
            value={currentValue}
            onChangeText={currentSetter}
            keyboardType="numeric"
            secureTextEntry
            maxLength={8}
            autoCorrect={false}
            autoComplete="off"
            spellCheck={false}
          />

          {error ? <Text style={styles.errorText}>{error}</Text> : null}

          <View style={styles.modalActions}>
            <TouchableOpacity style={styles.modalCancel} onPress={handleClose}>
              <Text style={styles.modalCancelText}>{t('common.cancel')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.modalConfirm} onPress={handleNext} disabled={loading}>
              <LinearGradient colors={['#D4AF37', '#B8960C']} style={styles.modalConfirmGrad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}>
                <Text style={styles.modalConfirmText}>
                  {loading
                   ? t('settings.checking')
                    : step === 'confirm'
                   ? t('settings.savePin')
                    : t('settings.nextArrow')}
                </Text>
              </LinearGradient>
            </TouchableOpacity>
          </View>
        </View>
      </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/* ─── Audit Log Modal ─── */
function AuditLogModal({ visible, onClose, auditLog }: {
  visible: boolean;
  onClose: () => void;
  auditLog: Array<{ id: string; action: string; timestamp: number; blockHash: string }>;
}) {
  const { t } = useLanguage();
  const { colors: tc } = useTheme();
  const styles = useMemo(() => makeStyles(tc), [tc]);
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={[styles.modalSheet, { maxHeight: '85%' }]}>
          <View style={styles.modalHandle} />
          <View style={styles.auditHeader}>
            <View style={styles.auditHeaderLeft}>
              <View style={[styles.settingIcon, { backgroundColor: 'rgba(139,92,246,0.15)' }]}>
                <Feather name="list" size={16} color={tc.purple} />
              </View>
              <View>
                <Text style={styles.modalTitle}>{t('settings.auditLogTitle')}</Text>
                <Text style={styles.modalSubtitle}>
                  {t('settings.auditLogEntriesCount', { count: auditLog.length })}
                </Text>
              </View>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Feather name="x" size={18} color={tc.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 420 }}>
            {auditLog.length === 0 ? (
              <View style={styles.auditEmpty}>
                <Feather name="check-circle" size={32} color={tc.textMuted} />
                <Text style={styles.auditEmptyText}>{t('settings.auditLogEmpty')}</Text>
              </View>
            ) : (
              [...auditLog].reverse().map((entry, i) => (
                <View key={entry.id} style={[styles.auditEntry, i > 0 && { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.06)' }]}>
                  <View style={styles.auditDot} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.auditAction}>{entry.action}</Text>
                    <Text style={styles.auditTime}>{new Date(entry.timestamp).toLocaleString()}</Text>
                    <Text style={styles.auditHash} numberOfLines={1}>#{entry.blockHash.slice(0, 20)}…</Text>
                  </View>
                </View>
              ))
            )}
          </ScrollView>

          <TouchableOpacity style={[styles.modalConfirm, { marginTop: 12, borderRadius: 14, overflow: 'hidden' }]} onPress={onClose}>
            <LinearGradient colors={['rgba(255,255,255,0.08)', 'rgba(255,255,255,0.04)']} style={styles.modalConfirmGrad}>
              <Text style={[styles.modalConfirmText, { color: tc.text }]}>{t('common.close')}</Text>
            </LinearGradient>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

/* ─── Backup Modal ─── */
function BackupModal({ visible, onClose, items, guardians, legacy, encryptData }: {
  visible: boolean;
  onClose: () => void;
  items: any[];
  guardians: any[];
  legacy: any;
  encryptData: (data: string) => string | Promise<string>;
}) {
  const { t } = useLanguage();
  const [copied, setCopied] = useState(false);
  const [encryptedBackup, setEncryptedBackup] = useState('');
  const [backupLoading, setBackupLoading] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => { if (copiedTimer.current) clearTimeout(copiedTimer.current); }, []);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    setBackupLoading(true);
    (async () => {
      try {
        const out = await encryptData(JSON.stringify({ items, guardians, legacy }));
        if (!cancelled) setEncryptedBackup(typeof out === 'string' ? out : '');
      } catch {
        if (!cancelled) setEncryptedBackup('');
      } finally {
        if (!cancelled) setBackupLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [visible, items, guardians, legacy, encryptData]);

  const shortKey = encryptedBackup ? encryptedBackup.slice(0, 80) + '…' : '';

  const handleCopy = async () => {
    if (!encryptedBackup) return;
    try {
      if (Platform.OS === 'web') {
        await (navigator as any).clipboard.writeText(encryptedBackup);
      } else {
        Clipboard.setString(encryptedBackup);
      }
      setCopied(true);
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(false), 2500);
      if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {
      Alert.alert(t('settings.copyFailedTitle'), t('settings.copyFailedMsg'));
    }
  };

  const handleDownload = () => {
    if (!encryptedBackup) return;
    if (Platform.OS === 'web') {
      try {
        const blob = new Blob([encryptedBackup], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `auryx-backup-${Date.now()}.enc`;
        a.click();
        URL.revokeObjectURL(url);
      } catch {
        Alert.alert(t('settings.downloadFailedTitle'), t('settings.downloadFailedMsg'));
      }
    } else {
      Alert.alert(t('settings.exportTitle'), t('settings.exportMsg'));
    }
  };

  const { colors: tc } = useTheme();
  const styles = useMemo(() => makeStyles(tc), [tc]);
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalSheet}>
          <View style={styles.modalHandle} />
          <View style={styles.auditHeader}>
            <View style={styles.auditHeaderLeft}>
              <View style={[styles.settingIcon, { backgroundColor: 'rgba(20,184,166,0.15)' }]}>
                <Feather name="cloud" size={16} color={tc.teal} />
              </View>
              <View>
                <Text style={styles.modalTitle}>{t('settings.backupTitle')}</Text>
                <Text style={styles.modalSubtitle}>{t('settings.backupSubtitle2')}</Text>
              </View>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Feather name="x" size={18} color={tc.textSecondary} />
            </TouchableOpacity>
          </View>

          <View style={styles.backupStats}>
            {[
              { label: t('settings.backupStatItems'), value: items.length, color: tc.blue },
              { label: t('settings.backupStatGuardians'), value: guardians.length, color: tc.purple },
              { label: t('settings.backupStatEncryption'), value: 'AES-256', color: tc.teal },
            ].map((s) => (
              <View key={s.label} style={styles.backupStatCell}>
                <Text style={[styles.backupStatVal, { color: s.color }]}>{s.value}</Text>
                <Text style={styles.backupStatLbl}>{s.label}</Text>
              </View>
            ))}
          </View>

          <View style={styles.backupPreview}>
            <Text style={styles.backupPreviewLabel}>{t('settings.backupPreviewLabel')}</Text>
            <Text style={styles.backupPreviewText} numberOfLines={3}>
              {backupLoading ? t('common.loading') : shortKey}
            </Text>
          </View>

          <View style={styles.modalActions}>
            <TouchableOpacity style={styles.modalCancel} onPress={handleCopy} disabled={backupLoading || !encryptedBackup}>
              <Feather name={copied ? 'check' : 'copy'} size={14} color={copied ? tc.green : tc.textSecondary} style={{ marginRight: 6 }} />
              <Text style={[styles.modalCancelText, copied && { color: tc.green }]}>
                {copied ? t('common.copied') : t('common.copy')}
              </Text>
            </TouchableOpacity>
            {Platform.OS === 'web' && (
              <TouchableOpacity style={styles.modalConfirm} onPress={handleDownload} disabled={backupLoading || !encryptedBackup}>
                <LinearGradient colors={['#14B8A6', '#0D9488']} style={styles.modalConfirmGrad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}>
                  <Feather name="download" size={14} color="#fff" style={{ marginRight: 6 }} />
                  <Text style={styles.modalConfirmText}>{t('settings.backupDownload')}</Text>
                </LinearGradient>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

/* ─── Edit Profile Modal ─── */
function EditProfileModal({
  visible, currentName, currentEmail, onConfirm, onCancel,
}: {
  visible: boolean; currentName: string; currentEmail: string;
  onConfirm: (name: string, email: string) => void; onCancel: () => void;
}) {
  const { t } = useLanguage();
  const { colors: tc } = useTheme();
  const styles = useMemo(() => makeStyles(tc), [tc]);
  const [name, setName] = useState(currentName);
  const [email, setEmail] = useState(currentEmail);
  const [nameErr, setNameErr] = useState('');
  const [emailErr, setEmailErr] = useState('');

  useEffect(() => {
    if (visible) { setName(currentName); setEmail(currentEmail); setNameErr(''); setEmailErr(''); }
  }, [visible, currentName, currentEmail]);

  const handleSave = () => {
    const n = name.trim();
    const e = email.trim().toLowerCase();
    if (!n) { setNameErr(t('onboarding.nameRequired')); return; }
    if (!e || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) { setEmailErr(t('guardians.invalidEmail')); return; }
    onConfirm(n, e);
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onCancel} statusBarTranslucent>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.7)' }]}
          onPress={onCancel}
        />
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHandle} />
            <Text style={styles.modalTitle}>{t('settings.editProfileTitle')}</Text>
            <Text style={styles.modalSubtitle}>{t('settings.editProfileSub')}</Text>

            <View style={styles.profileInputGroup}>
              <View style={styles.profileInputLabel}>
                <Feather name="user" size={13} color={tc.gold} />
                <Text style={styles.profileLabelText}>{t('settings.profileNameLabel')}</Text>
              </View>
              <TextInput
                style={[styles.pinInput, nameErr ? { borderColor: tc.red } : null]}
                placeholder={t('onboarding.namePlaceholder')}
                placeholderTextColor={tc.textMuted}
                value={name}
                onChangeText={v => { setName(v); setNameErr(''); }}
                autoCapitalize="words"
                autoCorrect={false}
                returnKeyType="next"
              />
              {nameErr ? <Text style={styles.errorText}>{nameErr}</Text> : null}
            </View>

            <View style={styles.profileInputGroup}>
              <View style={styles.profileInputLabel}>
                <Feather name="mail" size={13} color={tc.purple} />
                <Text style={styles.profileLabelText}>{t('settings.profileEmailLabel')}</Text>
              </View>
              <TextInput
                style={[styles.pinInput, emailErr ? { borderColor: tc.red } : null]}
                placeholder={t('onboarding.emailPlaceholder')}
                placeholderTextColor={tc.textMuted}
                value={email}
                onChangeText={v => { setEmail(v); setEmailErr(''); }}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="done"
                onSubmitEditing={handleSave}
              />
              {emailErr ? <Text style={styles.errorText}>{emailErr}</Text> : null}
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancel} onPress={onCancel}>
                <Text style={styles.modalCancelText}>{t('common.cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalConfirm} onPress={handleSave}>
                <LinearGradient colors={['#D4AF37', '#B8962E']} style={styles.modalConfirmGrad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}>
                  <Text style={styles.modalConfirmText}>{t('settings.saveProfile')}</Text>
                </LinearGradient>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

/* ─── Confirm Modal ─── */
function ConfirmModal({ visible, title, message, confirmLabel, confirmColor = '#EF4444', onConfirm, onCancel }: {
  visible: boolean; title: string; message: string;
  confirmLabel: string; confirmColor?: string;
  onConfirm: () => void; onCancel: () => void;
}) {
  const { t } = useLanguage();
  const { colors: tc } = useTheme();
  const styles = useMemo(() => makeStyles(tc), [tc]);
  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onCancel}>
      <View style={styles.modalOverlay}>
        <View style={[styles.modalSheet, { paddingBottom: 28 }]}>
          <View style={styles.modalHandle} />
          <Text style={styles.modalTitle}>{title}</Text>
          <Text style={[styles.modalSubtitle, { marginBottom: 24 }]}>{message}</Text>
          <View style={styles.modalActions}>
            <TouchableOpacity style={styles.modalCancel} onPress={onCancel}>
              <Text style={styles.modalCancelText}>{t('common.cancel')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.modalConfirm, { backgroundColor: `${confirmColor}20`, borderRadius: 14, borderWidth: 1, borderColor: `${confirmColor}40` }]}
              onPress={onConfirm}
            >
              <Text style={[styles.modalConfirmText, { color: confirmColor }]}>{confirmLabel}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

/* ─── Delete Account PIN Modal ─── */
function DeletePinModal({
  visible, onClose, onSubmit, busy,
}: {
  visible: boolean;
  onClose: () => void;
  onSubmit: (pin: string) => Promise<boolean>;
  busy: boolean;
}) {
  const { t, language } = useLanguage();
  const isAr = (language ?? 'ar').startsWith('ar');
  const { colors: tc } = useTheme();
  const styles = useMemo(() => makeStyles(tc), [tc]);
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (visible) { setPin(''); setError(''); }
  }, [visible]);

  const handleConfirm = async () => {
    if (pin.length < 4) {
      setError(t('settings.changePinErrCurrent') || (isAr ? 'أدخل رمز الدخول الحالي' : 'Enter your current PIN'));
      return;
    }
    setError('');
    const ok = await onSubmit(pin);
    if (!ok) {
      setError(t('settings.changePinErrIncorrect') || (isAr ? 'رمز الدخول غير صحيح' : 'Incorrect PIN'));
      setPin('');
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHandle} />
            <Text style={styles.modalTitle}>
              {t('settings.deleteAccountPinTitle') || (isAr ? 'تأكيد الهوية' : 'Verify your identity')}
            </Text>
            <Text style={styles.modalSubtitle}>
              {t('settings.deleteAccountPinSub') || (isAr
                ? 'أدخل رمز دخولك الحالي للمتابعة. بدون الرمز الصحيح لا يتم أي حذف.'
                : 'Enter your current PIN to continue. Nothing is deleted without the correct PIN.')}
            </Text>
            <TextInput
              style={styles.pinInput}
              placeholder={t('settings.pinPlaceholderCurrent') || (isAr ? 'رمز الدخول الحالي' : 'Current PIN')}
              placeholderTextColor={tc.textMuted}
              value={pin}
              onChangeText={(v) => { setPin(v); setError(''); }}
              keyboardType="numeric"
              secureTextEntry
              maxLength={8}
              autoFocus
              autoCorrect={false}
              autoComplete="off"
              spellCheck={false}
            />
            {error ? <Text style={styles.errorText}>{error}</Text> : null}
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancel} onPress={onClose} disabled={busy}>
                <Text style={styles.modalCancelText}>{t('common.cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalConfirm} onPress={handleConfirm} disabled={busy}>
                <LinearGradient colors={['#EF4444', '#B91C1C']} style={styles.modalConfirmGrad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}>
                  <Text style={styles.modalConfirmText}>
                    {busy
                      ? (t('common.loading') || (isAr ? 'جارٍ الحذف…' : 'Deleting…'))
                      : (t('settings.deleteAccountConfirm') || (isAr ? 'تأكيد الحذف' : 'Confirm deletion'))}
                  </Text>
                </LinearGradient>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/* ─── Settings Screen ─── */
export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t, language, setLanguage } = useLanguage();
  const {
    lock, wipeAll,
    biometricsEnabled, biometricsAvailable, enableBiometrics, disableBiometrics,
    setupDecoyPin, changePin, verifyPin,
  } = useAuth();
  const { signOut } = useClerkAuth();
  const { user } = useUser();
  const { items, auditLog, guardians, legacy, encryptData, updateLegacy } = useVault();
  const { checkAndGate } = usePremiumGuard();

  const [decoyVaultEnabled, setDecoyVaultEnabled] = useState(false);
  const [stealthMode, setStealthMode] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);

  const [recoveryEmail, setRecoveryEmailState] = useState<string | null>(null);
  const [showRecoveryModal, setShowRecoveryModal] = useState(false);

  useEffect(() => {
    getStealthMode().then(val => setStealthMode(val));
  }, []);

  useEffect(() => {
    SecureStore.getItemAsync(RECOVERY_EMAIL_LOCAL_KEY)
      .then((v) => { if (v) setRecoveryEmailState(v); })
      .catch(() => {});
  }, []);

  const [showDecoyModal, setShowDecoyModal] = useState(false);
  const [showChangePinModal, setShowChangePinModal] = useState(false);
  const [showAuditLog, setShowAuditLog] = useState(false);
  const [showBackupModal, setShowBackupModal] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [showEditProfile, setShowEditProfile] = useState(false);
  const [showDeleteAccountConfirm, setShowDeleteAccountConfirm] = useState(false);
  const [showDeletePinModal, setShowDeletePinModal] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const tabBarHeight = 60 + (Platform.OS === 'web' ? 34 : insets.bottom);

  const handleRestorePurchases = async () => {
    setIsRestoring(true);
    try {
      const customerInfo = await Purchases.restorePurchases();
      const hasActiveEntitlement = customerInfo.entitlements.active['premium'] !== undefined;

      if (hasActiveEntitlement) {
        Alert.alert(t('sub.successTitle') || 'تم بنجاح ✅', 'تم استعادة اشتراكك، استمتع بالمزايا!');
      } else {
        Alert.alert('عذراً', 'لم يتم العثور على مشتريات سابقة مرتبطة بهذا الحساب.');
      }
    } catch (error: any) {
      if (!error.userCancelled) {
        Alert.alert('خطأ', 'حدث خطأ أثناء محاولة الاستعادة.');
        console.error('Restore error:', error);
      }
    } finally {
      setIsRestoring(false);
    }
  };

  const handleBiometricsToggle = async (val: boolean) => {
    if (val) {
      if (Platform.OS === 'web') {
        Alert.alert(t('settings.biometricsNotAvailableTitle'), t('settings.biometricsNotAvailableMsg'));
        return;
      }
      if (!biometricsAvailable) {
        Alert.alert(t('settings.biometricsNotAvailableTitle'), t('settings.biometricsNotEnrolledMsg'));
        return;
      }
      const success = await enableBiometrics();
      if (!success) {
        Alert.alert(t('settings.biometricsFailedTitle'), t('settings.biometricsFailedMsg'));
      } else {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        Alert.alert(t('settings.biometricsEnabledTitle'), t('settings.biometricsEnabledMsg'));
      }
    } else {
      Alert.alert(t('settings.disableBiometricsTitle'), t('settings.disableBiometricsMsg'), [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('common.disable'), style: 'destructive', onPress: disableBiometrics },
      ]);
    }
  };

  const handleDecoyToggle = async (val: boolean) => {
    if (val) {
      const allowed = await checkAndGate('decoy_vault');
      if (!allowed) return;
      setShowDecoyModal(true);
    } else {
      Alert.alert(t('settings.disableDecoyTitle'), t('settings.disableDecoyMsg'), [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('common.disable'), style: 'destructive', onPress: () => setDecoyVaultEnabled(false) },
      ]);
    }
  };

  const handleDecoyPinSet = async (pin: string) => {
    try {
      await setupDecoyPin(pin);
      setDecoyVaultEnabled(true);
      setShowDecoyModal(false);
      if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert(t('settings.decoyActiveTitle'), t('settings.decoyActiveMsg'));
    } catch (err) {
      console.warn('[auryx][settings] handleDecoyPinSet error:', err);
      Alert.alert(t('settings.genericErrorTitle'), t('settings.genericErrorMsg'));
    }
  };

  const handleLogoutConfirmed = async () => {
    try {
      setShowLogoutConfirm(false);
      if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      await signOut();
      lock();
    } catch (err) {
      console.warn('[auryx][settings] handleLogoutConfirmed error:', err);
      Alert.alert(t('settings.genericErrorTitle'), t('settings.genericErrorMsg'));
    }
  };

  const performAccountDeletion = async () => {
    if (isDeleting) return;
    setIsDeleting(true);
    try {
      if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      const serverRes = await deleteAccountOnServer();
      if (!serverRes.success) {
        Alert.alert(t('settings.genericErrorTitle'), serverRes.error || t('settings.genericErrorMsg'));
        return;
      }
      await wipeAll();
      try {
        await user?.delete();
      } catch (err) {
        console.warn('[auryx][settings] clerk user delete failed:', err);
      }
      lock();
    } catch (err) {
      console.warn('[auryx][settings] performAccountDeletion error:', err);
      Alert.alert(t('settings.genericErrorTitle'), t('settings.genericErrorMsg'));
    } finally {
      setIsDeleting(false);
    }
  };

  const handleDeletePinSubmit = async (pin: string): Promise<boolean> => {
    const ok = await verifyPin(pin);
    if (!ok) return false;
    setShowDeletePinModal(false);
    await performAccountDeletion();
    return true;
  };

  const handleSupport = async () => {
    const subject = isAr ? 'طلب دعم — Auryx' : 'Support request — Auryx';
    const body = isAr
      ? 'مرحبًا فريق Auryx،\n\nأواجه المشكلة / الاستفسار التالي:\n\n'
      : 'Hi Auryx team,\n\nI have the following issue / question:\n\n';
    const mailto = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    try {
      if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      if (Platform.OS === 'ios') {
        const gmail = `googlegmail:///co?to=${SUPPORT_EMAIL}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
        if (await Linking.canOpenURL(gmail)) { await Linking.openURL(gmail); return; }
      }
      if (await Linking.canOpenURL(mailto)) { await Linking.openURL(mailto); return; }
      throw new Error('no_mail_client');
    } catch {
      Clipboard.setString(SUPPORT_EMAIL);
      Alert.alert(
        t('settings.support') || (isAr ? 'الدعم والمساعدة' : 'Support & Help'),
        isAr ? `تم نسخ بريد الدعم: ${SUPPORT_EMAIL}` : `Support email copied: ${SUPPORT_EMAIL}`,
      );
    }
  };

  // ← فتح الروابط القانونية بدقة
  const openLegal = (url: string) => {
    Linking.openURL(url).catch(() => {
      Alert.alert(isAr ? 'تعذر فتح الرابط' : 'Could not open link', url);
    });
  };

  const toggleLanguage = () => {
    const newLang = language === 'en' ? 'ar' : 'en';
    setLanguage(newLang);
    if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  };

  const { colors: tc, mode: themeMode, setMode: setThemeMode } = useTheme();
  const styles = useMemo(() => makeStyles(tc), [tc]);
  const isRTL = (language ?? 'ar').startsWith('ar');
  const isAr = isRTL;

  const modeLabels: Record<ThemeMode, string> = {
    dark: t('settings.modeDark'),
    light: t('settings.modeLight'),
    system: t('settings.modeSystem'),
  };

  return (
    <View style={[styles.container, { backgroundColor: tc.background }]}>
      <ScreenGlow color="#3B82F6" icon="settings" />
      <View style={[styles.header, { paddingTop: insets.top + (Platform.OS === 'web' ? 67 : 0) }]}>
        <Text style={styles.headerTitle}>{t('settings.title')}</Text>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.scrollContent, { paddingBottom: tabBarHeight + 20 }]}
      >
        {legacy.userRole === 'owner' && (
          <>
            <SectionHeader title={t('settings.myProfile')} />
            <GlassCard style={styles.sectionCard} padding={0}>
              <View style={styles.profileCard}>
                <View style={styles.profileAvatarRow}>
                  <View style={styles.profileAvatar}>
                    <Text style={styles.profileAvatarText}>
                      {(legacy.ownerName ?? '?').charAt(0).toUpperCase()}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.profileName} numberOfLines={1}>
                      {legacy.ownerName ?? '—'}
                    </Text>
                    <Text style={styles.profileEmail} numberOfLines={1}>
                      {legacy.ownerEmail ?? '—'}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.profileEditBtn}
                    onPress={() => setShowEditProfile(true)}
                    activeOpacity={0.7}
                  >
                    <Feather name="edit-2" size={14} color={tc.gold} />
                    <Text style={styles.profileEditText}>{t('settings.editProfile')}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </GlassCard>
          </>
        )}

        {legacy.userRole === 'beneficiary' && (
          <>
            <SectionHeader title={t('settings.connectedVault')} />
            <GlassCard style={styles.sectionCard} padding={0}>
              <View style={styles.profileCard}>
                <View style={styles.profileAvatarRow}>
                  <View style={[styles.profileAvatar, { backgroundColor: 'rgba(212,175,55,0.15)', borderColor: 'rgba(212,175,55,0.35)' }]}>
                    <Text style={styles.profileAvatarText}>
                      {(legacy.beneficiaryOwnerName ?? legacy.ownerEmail ?? '?').charAt(0).toUpperCase()}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.profileName} numberOfLines={1}>
                      {legacy.beneficiaryOwnerName || '—'}
                    </Text>
                    <Text style={styles.profileEmail} numberOfLines={1}>
                      {legacy.ownerEmail || t('settings.noVaultLinked')}
                    </Text>
                  </View>
                  <View style={[styles.profileEditBtn, { backgroundColor: 'rgba(239,68,68,0.10)', borderColor: 'rgba(239,68,68,0.22)' }]}>
                    <Feather name="shield" size={13} color={tc.red} />
                    <Text style={[styles.profileEditText, { color: tc.red }]}>{t('emergency.roleBeneficiary')}</Text>
                  </View>
                </View>
              </View>
            </GlassCard>
          </>
        )}

        <SectionHeader title={t('settings.security')} />
        <GlassCard style={styles.sectionCard} padding={0}>
          <SettingRow
            icon="key"
            title={t('settings.changePin')}
            subtitle={t('settings.changePinSub')}
            onPress={() => setShowChangePinModal(true)}
          />
          <View style={styles.rowDivider} />
          <SettingRow
            icon="activity"
            iconColor={tc.purple}
            title={t('settings.biometrics')}
            subtitle={
              Platform.OS === 'web'
               ? t('settings.biometricsSubWeb')
                : biometricsAvailable
               ? biometricsEnabled
                 ? t('settings.biometricsSubActive')
                  : t('settings.biometricsSubInactive')
                : t('settings.biometricsSubNone')
            }
            isToggle
            value={biometricsEnabled}
            onToggle={handleBiometricsToggle}
          />
          <View style={styles.rowDivider} />
          <SettingRow
            icon="mail"
            iconColor={tc.teal}
            title={t('recovery.title')}
            subtitle={recoveryEmail ? `${t('recovery.currentEmail')}: ${recoveryEmail}` : t('recovery.noEmail')}
            onPress={() => setShowRecoveryModal(true)}
          />
          <View style={styles.rowDivider} />
          <SettingRow
            icon="eye-off"
            iconColor={tc.blue}
            title={t('settings.decoyVault')}
            subtitle={
              decoyVaultEnabled
               ? t('settings.decoyPinActive')
                : t('settings.decoyVaultSub')
            }
            isToggle
            value={decoyVaultEnabled}
            onToggle={handleDecoyToggle}
          />
          <View style={styles.rowDivider} />
          <SettingRow
            icon="cpu"
            iconColor={tc.teal}
            title={t('settings.stealthMode')}
            subtitle={t('settings.stealthModeSub')}
            isToggle
            value={stealthMode}
            onToggle={async (val: boolean) => {
              setStealthMode(val);
              await saveStealthMode(val);
              if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            }}
          />
          <View style={styles.rowDivider} />
          <SettingRow
            icon="list"
            iconColor={tc.purple}
            title={t('settings.auditLog')}
            subtitle={t('settings.auditLogSubCount', { count: auditLog.length })}
            onPress={() => setShowAuditLog(true)}
          />
        </GlassCard>

        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => router.push('/help' as any)}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            borderRadius: 16,
            borderWidth: 1,
            padding: 16,
            marginTop: 24,
            marginBottom: 14,
            borderColor: 'rgba(212,175,55,0.28)',
            backgroundColor: 'rgba(212,175,55,0.07)',
          }}
        >
          <View style={{
            width: 40,
            height: 40,
            borderRadius: 12,
            backgroundColor: 'rgba(212,175,55,0.15)',
            alignItems: 'center',
            justifyContent: 'center',
          }}>
            <Feather name="book-open" size={18} color="#D4AF37" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 14, fontWeight: '600', color: '#D4AF37', fontFamily: 'Poppins_600SemiBold' }}>
              {isRTL ? 'دليل الاستخدام' : 'Help Guide'}
            </Text>
            <Text style={{ fontSize: 11, color: '#94A3B8', marginTop: 2, fontFamily: 'Poppins_400Regular' }}>
              {isRTL
                ? 'شرح كل ميزة + سياسة الخصوصية + بحث ذكي'
                : 'Every feature explained + privacy policy + smart search'}
            </Text>
          </View>
          <Feather
            name={isRTL ? 'chevron-left' : 'chevron-right'}
            size={16}
            color="#94A3B8"
          />
        </TouchableOpacity>

        <SectionHeader title={t('settings.language')} />
        <GlassCard style={styles.sectionCard} padding={0}>
          <TouchableOpacity style={styles.settingRow} onPress={toggleLanguage} activeOpacity={0.7}>
            <View style={[styles.settingIcon, { backgroundColor: 'rgba(59,130,246,0.15)' }]}>
              <Feather name="globe" size={18} color={tc.blue} />
            </View>
            <View style={styles.settingContent}>
              <Text style={styles.settingTitle}>{t('settings.changeLanguage')}</Text>
              <Text style={styles.settingSubtitle}>{language === 'en' ? 'English → العربية' : 'العربية → English'}</Text>
            </View>
            <View style={styles.langBadge}>
              <Text style={styles.langBadgeText}>{language === 'en' ? 'EN' : 'AR'}</Text>
            </View>
          </TouchableOpacity>
        </GlassCard>

        <SectionHeader title={t('settings.appearance')} />
        <GlassCard style={styles.sectionCard} padding={0}>
          {(['dark', 'light', 'system'] as ThemeMode[]).map((m, idx, arr) => {
            const isSelected = themeMode === m;
            return (
              <React.Fragment key={m}>
                <TouchableOpacity
                  style={styles.settingRow}
                  onPress={() => {
                    setThemeMode(m);
                    if (Platform.OS !== 'web') Haptics.selectionAsync();
                  }}
                  activeOpacity={0.7}
                >
                  <View style={[styles.settingIcon, { backgroundColor: isSelected ? `${tc.gold}20` : `${tc.textMuted}15` }]}>
                    <Feather name={m === 'dark' ? 'moon' : m === 'light' ? 'sun' : 'smartphone'} size={18} color={isSelected ? tc.gold : tc.textMuted} />
                  </View>
                  <View style={styles.settingContent}>
                    <Text style={[styles.settingTitle, isSelected && { color: tc.gold }]}>{modeLabels[m]}</Text>
                  </View>
                  {isSelected && <Feather name="check-circle" size={18} color={tc.gold} />}
                </TouchableOpacity>
                {idx < arr.length - 1 && <View style={styles.rowDivider} />}
              </React.Fragment>
            );
          })}
        </GlassCard>

        <SectionHeader title={t('settings.backup')} />
        <GlassCard style={styles.sectionCard} padding={0}>
          <SettingRow
            icon="cloud"
            iconColor={tc.teal}
            title={t('settings.encryptedBackup')}
            subtitle={t('settings.backupSubExport', { count: items.length })}
            onPress={() => {
              if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              setShowBackupModal(true);
            }}
          />
          <View style={styles.rowDivider} />
          <SettingRow
            icon="download-cloud"
            iconColor={tc.blue}
            title={t('settings.backup_now')}
            subtitle={t('settings.backupNowSub')}
            onPress={() => {
              if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              setShowBackupModal(true);
            }}
          />
        </GlassCard>

        <SectionHeader title={t('settings.subscription') || 'الاشتراك'} />
        <GlassCard style={styles.sectionCard} padding={0}>
          <TouchableOpacity
            style={styles.settingRow}
            onPress={handleRestorePurchases}
            disabled={isRestoring}
            activeOpacity={0.7}
          >
            <View style={[styles.settingIcon, { backgroundColor: 'rgba(212,175,55,0.15)' }]}>
              {isRestoring ? (
                <ActivityIndicator size="small" color={tc.gold} />
              ) : (
                <Feather name="refresh-cw" size={18} color={tc.gold} />
              )}
            </View>
            <View style={styles.settingContent}>
              <Text style={styles.settingTitle}>{t('settings.restorePurchases') || 'استعادة المشتريات'}</Text>
              <Text style={styles.settingSubtitle}>
                {t('settings.restorePurchasesSubtitle') || 'استرجع اشتراكك إذا قمت بتغيير الجهاز'}
              </Text>
            </View>
            {isRestoring && <ActivityIndicator size="small" color={tc.gold} style={{ marginLeft: 8 }} />}
          </TouchableOpacity>
        </GlassCard>

        {/* ← الدعم والمساعدة */}
        <SectionHeader title={t('settings.support') || (isAr ? 'الدعم والمساعدة' : 'Support & Help')} />
        <GlassCard style={styles.sectionCard} padding={0}>
          <TouchableOpacity
            style={styles.settingRow}
            onPress={() => { void handleSupport(); }}
            activeOpacity={0.7}
          >
            <View style={[styles.settingIcon, { backgroundColor: `${tc.green}20` }]}>
              <Feather name="headphones" size={18} color={tc.green} />
            </View>
            <View style={styles.settingContent}>
              <Text style={[styles.settingTitle, { color: tc.green }]}>
                {t('settings.supportContact') || (isAr ? 'تواصل مع الدعم' : 'Contact support')}
              </Text>
              <Text style={styles.settingSubtitle}>
                {isAr
                  ? `${SUPPORT_EMAIL} — نرد عليك بأسرع وقت`
                  : `${SUPPORT_EMAIL} — we reply as soon as possible`}
              </Text>
            </View>
            <Feather name={isRTL ? 'chevron-left' : 'chevron-right'} size={16} color={tc.green} />
          </TouchableOpacity>
        </GlassCard>

        {/* ← Legal & Privacy (أخضر) بين الدعم والخطر */}
        <SectionHeader title={t('settings.legal') || (isAr ? 'القانونية والخصوصية' : 'Legal & Privacy')} />
        <GlassCard style={styles.sectionCard} padding={0}>
          <TouchableOpacity
            style={styles.settingRow}
            onPress={() => openLegal(PRIVACY_URL)}
            activeOpacity={0.7}
          >
            <View style={[styles.settingIcon, { backgroundColor: `${tc.green}20` }]}>
              <Feather name="shield" size={18} color={tc.green} />
            </View>
            <View style={styles.settingContent}>
              <Text style={[styles.settingTitle, { color: tc.green }]}>
                {isAr ? 'سياسة الخصوصية' : 'Privacy Policy'}
              </Text>
              <Text style={styles.settingSubtitle}>
                {isAr ? 'كيف نحمي بياناتك ونلتزم بخصوصيتك' : 'How we protect your data and privacy'}
              </Text>
            </View>
            <Feather name={isRTL ? 'chevron-left' : 'chevron-right'} size={16} color={tc.green} />
          </TouchableOpacity>
          <View style={styles.rowDivider} />
          <TouchableOpacity
            style={styles.settingRow}
            onPress={() => openLegal(TERMS_URL)}
            activeOpacity={0.7}
          >
            <View style={[styles.settingIcon, { backgroundColor: `${tc.green}20` }]}>
              <Feather name="file-text" size={18} color={tc.green} />
            </View>
            <View style={styles.settingContent}>
              <Text style={[styles.settingTitle, { color: tc.green }]}>
                {isAr ? 'شروط الاستخدام' : 'Terms of Use'}
              </Text>
              <Text style={styles.settingSubtitle}>
                {isAr ? 'قواعد وأحكام استخدام الخدمة' : 'Rules and terms for using the service'}
              </Text>
            </View>
            <Feather name={isRTL ? 'chevron-left' : 'chevron-right'} size={16} color={tc.green} />
          </TouchableOpacity>
        </GlassCard>

        {legacy.userRole === 'beneficiary' && (legacy.beneficiaryOwnerName || legacy.ownerEmail) && (
          <>
            <SectionHeader title={t('settings.ownerInfo')} />
            <GlassCard style={styles.sectionCard} padding={0}>
              <View style={styles.ownerInfoCard}>
                <View style={styles.ownerInfoIconRow}>
                  <View style={[styles.settingIcon, { backgroundColor: 'rgba(212,175,55,0.15)' }]}>
                    <Feather name="shield" size={18} color={tc.gold} />
                  </View>
                  <View style={styles.settingContent}>
                    <Text style={styles.settingTitle}>{t('settings.ownerInfoDesc')}</Text>
                  </View>
                </View>
                <View style={styles.rowDivider} />
                {legacy.beneficiaryOwnerName ? (
                  <View style={styles.ownerInfoRow}>
                    <Text style={styles.ownerInfoLabel}>{t('settings.ownerInfoNameLabel')}</Text>
                    <Text style={styles.ownerInfoValue}>{legacy.beneficiaryOwnerName}</Text>
                  </View>
                ) : null}
                {legacy.ownerEmail ? (
                  <>
                    <View style={styles.rowDivider} />
                    <View style={styles.ownerInfoRow}>
                      <Text style={styles.ownerInfoLabel}>{t('settings.ownerInfoEmailLabel')}</Text>
                      <Text style={styles.ownerInfoValue} numberOfLines={1}>{legacy.ownerEmail}</Text>
                    </View>
                  </>
                ) : null}
              </View>
            </GlassCard>
          </>
        )}

        <SectionHeader title={t('settings.danger')} />
        <GlassCard variant="red" style={styles.sectionCard} padding={0}>
          <SettingRow
            icon="log-out"
            iconColor={tc.orange}
            title={t('settings.logout')}
            subtitle={t('settings.logoutSub')}
            onPress={() => setShowLogoutConfirm(true)}
          />
          <View style={styles.rowDivider} />
          <SettingRow
            icon="trash-2"
            iconColor={tc.red}
            title={t('settings.deleteAccount') || (isAr ? 'حذف الحساب نهائيًا' : 'Delete account permanently')}
            subtitle={t('settings.deleteAccountSub') || (isAr
              ? 'يحذف كل بياناتك من الجهاز والخوادم وClerk. لا يمكن التراجع.'
              : 'Deletes all your data from device, servers and Clerk. Cannot be undone.')}
            isDanger
            onPress={() => setShowDeleteAccountConfirm(true)}
          />
        </GlassCard>

        <Text style={styles.version}>{t('settings.appVersion')}</Text>
      </ScrollView>

      {/* ── Modals ── */}
      <RecoveryEmailModal
        visible={showRecoveryModal}
        onClose={() => setShowRecoveryModal(false)}
        currentEmail={recoveryEmail}
        onVerified={(email) => {
          setRecoveryEmailState(email);
          SecureStore.setItemAsync(RECOVERY_EMAIL_LOCAL_KEY, email).catch(() => {});
        }}
      />

      <PinSetupModal
        visible={showDecoyModal}
        title={t('settings.decoyPinTitle')}
        subtitle={t('settings.decoyPinSubtitle')}
        onConfirm={handleDecoyPinSet}
        onCancel={() => setShowDecoyModal(false)}
      />

      <ChangePinModal
        visible={showChangePinModal}
        onClose={() => setShowChangePinModal(false)}
        verifyPin={verifyPin}
        changePin={changePin}
      />

      <AuditLogModal
        visible={showAuditLog}
        onClose={() => setShowAuditLog(false)}
        auditLog={auditLog}
      />

      <BackupModal
        visible={showBackupModal}
        onClose={() => setShowBackupModal(false)}
        items={items}
        guardians={guardians}
        legacy={legacy}
        encryptData={encryptData}
      />

      <EditProfileModal
        visible={showEditProfile}
        currentName={legacy.ownerName ?? ''}
        currentEmail={legacy.ownerEmail ?? ''}
        onConfirm={(name, email) => {
          updateLegacy({ ownerName: name, ownerEmail: email });
          setShowEditProfile(false);
        }}
        onCancel={() => setShowEditProfile(false)}
      />

      <ConfirmModal
        visible={showLogoutConfirm}
        title={t('settings.logout')}
        message={t('settings.logoutMessage')}
        confirmLabel={t('settings.lockLogout')}
        confirmColor={tc.orange}
        onConfirm={handleLogoutConfirmed}
        onCancel={() => setShowLogoutConfirm(false)}
      />

      <ConfirmModal
        visible={showDeleteAccountConfirm}
        title={t('settings.deleteAccount') || (isAr ? 'حذف الحساب نهائيًا' : 'Delete account permanently')}
        message={
          t('settings.deleteAccountMessage') || (isAr
            ? 'سيتم حذف: خزنتك ووسائطك وأوصياؤك وإرثك الرقمي وسجل عملياتك من هذا الجهاز، وجميع صفوف حسابك من خوادمنا، وحسابك من Clerk. اشتراك المتجر (Google Play/Apple) لا يُلغى هنا ويمكن استعادته لاحقًا. هذا الإجراء لا يمكن التراجع عنه.'
            : 'This will delete: your vault, media, guardians, digital legacy and audit log from this device, all account rows from our servers, and your Clerk account. Your store subscription (Google Play/Apple) is not cancelled here and can be restored later. This action cannot be undone.')
        }
        confirmLabel={t('settings.deleteAccountContinue') || (isAr ? 'متابعة' : 'Continue')}
        confirmColor={tc.red}
        onConfirm={() => {
          setShowDeleteAccountConfirm(false);
          setShowDeletePinModal(true);
        }}
        onCancel={() => setShowDeleteAccountConfirm(false)}
      />

      <DeletePinModal
        visible={showDeletePinModal}
        onClose={() => setShowDeletePinModal(false)}
        onSubmit={handleDeletePinSubmit}
        busy={isDeleting}
      />
    </View>
  );
}

const makeStyles = (tc: ThemeColors) => StyleSheet.create({
  container: { flex: 1 },
  header: { paddingHorizontal: 20, paddingBottom: 12 },
  headerTitle: {
    fontSize: 22, fontWeight: '700', color: tc.text,
    fontFamily: 'Poppins_700Bold', letterSpacing: 2,
  },
  scrollContent: { paddingHorizontal: 20 },
  sectionHeader: {
    fontSize: 11, fontWeight: '700', color: tc.textMuted,
    fontFamily: 'Poppins_700Bold', letterSpacing: 1.5,
    textTransform: 'uppercase', marginTop: 24, marginBottom: 8, marginLeft: 4,
  },
  sectionCard: { overflow: 'hidden' },
  settingRow: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    paddingVertical: 14, paddingHorizontal: 16,
  },
  settingIcon: {
    width: 38, height: 38, borderRadius: 12,
    alignItems: 'center', justifyContent: 'center',
  },
  settingContent: { flex: 1 },
  settingTitle: { fontSize: 14, fontWeight: '600', color: tc.text, fontFamily: 'Poppins_600SemiBold' },
  settingSubtitle: { fontSize: 11, color: tc.textSecondary, fontFamily: 'Poppins_400Regular', marginTop: 1 },
  rowDivider: { height: 1, backgroundColor: tc.separator, marginLeft: 68 },
  langBadge: {
    paddingVertical: 4, paddingHorizontal: 10, borderRadius: 8,
    backgroundColor: tc.blueGlass, borderWidth: 1, borderColor: 'rgba(59,130,246,0.30)',
  },
  langBadgeText: { fontSize: 12, fontWeight: '700', color: tc.blue, fontFamily: 'Poppins_700Bold' },
  version: {
    textAlign: 'center', fontSize: 12, color: tc.textMuted,
    fontFamily: 'Poppins_400Regular', marginTop: 24, marginBottom: 8,
  },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: '#0D1428', borderTopLeftRadius: 28, borderTopRightRadius: 28,
    padding: 24, paddingBottom: 44,
    borderTopWidth: 1, borderColor: 'rgba(212,175,55,0.20)',
  },
  modalHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: tc.glass, alignSelf: 'center', marginBottom: 20 },
  modalTitle: { fontSize: 18, fontWeight: '700', color: tc.text, fontFamily: 'Poppins_700Bold', marginBottom: 6 },
  modalSubtitle: { fontSize: 12, color: tc.textSecondary, fontFamily: 'Poppins_400Regular', marginBottom: 20, lineHeight: 18 },
  pinInput: {
    backgroundColor: tc.glass, borderWidth: 1, borderColor: tc.glassBorder,
    borderRadius: 12, paddingHorizontal: 14, paddingVertical: 14,
    color: tc.text, fontFamily: 'Poppins_400Regular',
    fontSize: 18, marginBottom: 12, letterSpacing: 6, textAlign: 'center',
  },
  errorText: {
    fontSize: 12, color: tc.red, fontFamily: 'Poppins_400Regular',
    marginBottom: 8, textAlign: 'center',
  },
  modalActions: { flexDirection: 'row', gap: 12, marginTop: 8 },
  modalCancel: {
    flex: 1, paddingVertical: 14, alignItems: 'center', flexDirection: 'row', justifyContent: 'center',
    backgroundColor: tc.glass, borderRadius: 14,
    borderWidth: 1, borderColor: tc.glassBorder,
  },
  modalCancelText: { color: tc.textSecondary, fontFamily: 'Poppins_600SemiBold', fontSize: 14 },
  modalConfirm: { flex: 1, borderRadius: 14, overflow: 'hidden' },
  modalConfirmGrad: { paddingVertical: 14, alignItems: 'center', flexDirection: 'row', justifyContent: 'center' },
  modalConfirmText: { color: '#fff', fontWeight: '700', fontFamily: 'Poppins_700Bold', fontSize: 14 },
  closeBtn: { padding: 4 },
  changePinHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 4 },
  changePinSteps: { flexDirection: 'row', gap: 6, paddingTop: 6 },
  changePinDot: {
    width: 8, height: 8, borderRadius: 4,
    backgroundColor: tc.glass, borderWidth: 1, borderColor: tc.glassBorder,
  },
  changePinDotActive: { backgroundColor: tc.gold, borderColor: tc.gold },
  changePinDotDone: { backgroundColor: tc.green, borderColor: tc.green },
  auditHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 },
  auditHeaderLeft: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  auditEmpty: { alignItems: 'center', gap: 12, paddingVertical: 32 },
  auditEmptyText: { fontSize: 13, color: tc.textMuted, fontFamily: 'Poppins_400Regular' },
  auditEntry: { flexDirection: 'row', gap: 12, paddingVertical: 10 },
  auditDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: tc.purple, marginTop: 4 },
  auditAction: { fontSize: 12, color: tc.text, fontFamily: 'Poppins_400Regular', lineHeight: 18 },
  auditTime: { fontSize: 10, color: tc.textSecondary, fontFamily: 'Poppins_400Regular', marginTop: 2 },
  auditHash: { fontSize: 9, color: tc.textMuted, fontFamily: 'Poppins_400Regular', marginTop: 1 },
  backupStats: { flexDirection: 'row', gap: 8, marginBottom: 16 },
  backupStatCell: { flex: 1, alignItems: 'center', paddingVertical: 12, backgroundColor: tc.glass, borderRadius: 12, borderWidth: 1, borderColor: tc.glassBorder },
  backupStatVal: { fontSize: 18, fontWeight: '700', fontFamily: 'Poppins_700Bold' },
  backupStatLbl: { fontSize: 10, color: tc.textMuted, fontFamily: 'Poppins_400Regular', marginTop: 2 },
  backupPreview: { backgroundColor: tc.glass, borderRadius: 12, borderWidth: 1, borderColor: tc.glassBorder, padding: 12, marginBottom: 16 },
  backupPreviewLabel: { fontSize: 9, letterSpacing: 1.5, color: tc.textMuted, fontFamily: 'Poppins_700Bold', textTransform: 'uppercase', marginBottom: 6 },
  backupPreviewText: { fontSize: 11, color: tc.textSecondary, fontFamily: 'Poppins_400Regular', lineHeight: 16 },
  profileCard: { padding: 16 },
  profileAvatarRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  profileAvatar: {
    width: 48, height: 48, borderRadius: 24,
    backgroundColor: 'rgba(212,175,55,0.15)',
    borderWidth: 1, borderColor: 'rgba(212,175,55,0.35)',
    alignItems: 'center', justifyContent: 'center',
  },
  profileAvatarText: { fontSize: 20, fontWeight: '700', color: tc.gold, fontFamily: 'Poppins_700Bold' },
  profileName: { fontSize: 15, fontWeight: '700', color: tc.text, fontFamily: 'Poppins_700Bold' },
  profileEmail: { fontSize: 12, color: tc.textMuted, fontFamily: 'Poppins_400Regular', marginTop: 2 },
  profileEditBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    paddingHorizontal: 12, paddingVertical: 7,
    backgroundColor: 'rgba(212,175,55,0.12)',
    borderRadius: 10, borderWidth: 1, borderColor: 'rgba(212,175,55,0.25)',
  },
  profileEditText: { fontSize: 12, color: tc.gold, fontFamily: 'Poppins_600SemiBold' },
  profileInputGroup: { marginBottom: 14 },
  profileInputLabel: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  profileLabelText: { fontSize: 12, color: tc.textSecondary, fontFamily: 'Poppins_600SemiBold' },
  ownerInfoCard: { overflow: 'hidden' },
  ownerInfoIconRow: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    paddingVertical: 14, paddingHorizontal: 16,
  },
  ownerInfoRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: 12, paddingHorizontal: 16, gap: 12,
  },
  ownerInfoLabel: { fontSize: 12, color: tc.textMuted, fontFamily: 'Poppins_400Regular' },
  ownerInfoValue: { fontSize: 13, color: tc.gold, fontFamily: 'Poppins_600SemiBold', flex: 1, textAlign: 'right' },
});