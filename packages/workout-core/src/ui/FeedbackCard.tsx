import { Ionicons } from '@expo/vector-icons';
import {
  deleteFeedbackItem,
  fetchFeedbackList,
  submitFeedback,
  updateFeedbackStatus,
  type CloudAppId,
  type FeedbackCategory,
  type FeedbackItemRecord,
  type FeedbackStatus,
} from '@gcastill/app-core';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { trackEvent } from '../analytics/analytics';
import { COLORS } from './theme';

export interface FeedbackCardProps {
  appId: CloudAppId;
  appVersion?: string;
  accentColor?: string;
}

const CATEGORIES: Array<{
  key: FeedbackCategory;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
}> = [
  { key: 'feature', label: 'Feature', icon: 'bulb-outline' },
  { key: 'bug', label: 'Bug', icon: 'bug-outline' },
  { key: 'feedback', label: 'Feedback', icon: 'chatbubble-ellipses-outline' },
];

const STATUS_META: Record<
  FeedbackStatus,
  { label: string; color: string; bg: string }
> = {
  new: { label: 'New', color: '#38BDF8', bg: 'rgba(56, 189, 248, 0.16)' },
  planned: { label: 'Planned', color: '#F59E0B', bg: 'rgba(245, 158, 11, 0.16)' },
  done: { label: 'Done', color: '#22C55E', bg: 'rgba(34, 197, 94, 0.16)' },
  archived: { label: 'Archived', color: '#94A3B8', bg: 'rgba(148, 163, 184, 0.14)' },
};

const APP_LABELS: Record<string, string> = {
  c25k: 'Couch to 5K',
  'tread-studio': 'Tread Studio',
  'pushup-100': 'Pushup 100',
  'chess-stats-hub': 'Chess Stats Hub',
};

export const FeedbackCard: React.FC<FeedbackCardProps> = ({
  appId,
  appVersion = '1.0.0',
  accentColor = COLORS.accent,
}) => {
  const [composeOpen, setComposeOpen] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);

  const [category, setCategory] = useState<FeedbackCategory>('feature');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [isAdmin, setIsAdmin] = useState(false);
  const [items, setItems] = useState<FeedbackItemRecord[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | FeedbackStatus>('all');
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await fetchFeedbackList();
      setIsAdmin(Boolean(res.isAdmin));
      setItems(Array.isArray(res.items) ? res.items : []);
    } catch {
      // Non-blocking if offline or not signed in
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const handleSubmit = async () => {
    const cleanTitle = title.trim();
    const cleanMessage = message.trim();
    if (cleanTitle.length < 3 || cleanMessage.length < 5) {
      Alert.alert(
        'A bit more detail',
        'Please enter a short title (at least 3 characters) and a brief description.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const created = await submitFeedback({
        appId,
        category,
        title: cleanTitle,
        message: cleanMessage,
        appVersion,
        platform: Platform.OS,
      });
      setTitle('');
      setMessage('');
      setCategory('feature');
      setComposeOpen(false);
      setItems((prev) => [created, ...prev]);
      trackEvent('feedback_submitted', { app: appId, category });
      Alert.alert('Thank you!', 'Your feedback has been received.');
    } catch (err) {
      Alert.alert(
        'Could not send feedback',
        err instanceof Error ? err.message : 'Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (id: string, nextStatus: FeedbackStatus) => {
    setBusyId(id);
    try {
      await updateFeedbackStatus(id, nextStatus);
      setItems((prev) =>
        prev.map((it) => (it.id === id ? { ...it, status: nextStatus } : it))
      );
    } catch (err) {
      Alert.alert(
        'Update failed',
        err instanceof Error ? err.message : 'Could not update status.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = (item: FeedbackItemRecord) => {
    Alert.alert('Delete Feedback?', `Remove "${item.title}" permanently?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          setBusyId(item.id);
          try {
            await deleteFeedbackItem(item.id);
            setItems((prev) => prev.filter((it) => it.id !== item.id));
          } catch (err) {
            Alert.alert(
              'Delete failed',
              err instanceof Error ? err.message : 'Could not delete item.'
            );
          } finally {
            setBusyId(null);
          }
        },
      },
    ]);
  };

  const newCount = items.filter((it) => it.status === 'new').length;
  const filteredItems =
    statusFilter === 'all'
      ? items
      : items.filter((it) => it.status === statusFilter);

  return (
    <>
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={styles.cardTitleWrap}>
            <Text style={styles.cardTitle}>Feedback &amp; Feature Requests</Text>
            <Text style={styles.cardSub}>
              Report a bug or suggest a feature to help shape upcoming updates
            </Text>
          </View>
          <Ionicons name="chatbox-ellipses-outline" size={20} color={accentColor} />
        </View>

        <View style={styles.actionRow}>
          <Pressable
            onPress={() => setComposeOpen(true)}
            style={({ pressed }) => [
              styles.primaryBtn,
              { backgroundColor: accentColor },
              pressed && { opacity: 0.85 },
            ]}
          >
            <Ionicons name="paper-plane-outline" size={16} color="#06120D" />
            <Text style={styles.primaryBtnText}>Send Feedback</Text>
          </Pressable>

          {(isAdmin || items.length > 0) && (
            <Pressable
              onPress={() => {
                setInboxOpen(true);
                void loadList();
              }}
              style={({ pressed }) => [
                styles.secondaryBtn,
                pressed && { opacity: 0.78 },
              ]}
            >
              <Ionicons
                name={isAdmin ? 'mail-unread-outline' : 'list-outline'}
                size={16}
                color={COLORS.textPrimary}
              />
              <Text style={styles.secondaryBtnText}>
                {isAdmin ? 'Admin Inbox' : 'My Requests'}
              </Text>
              {isAdmin && newCount > 0 ? (
                <View style={[styles.badge, { backgroundColor: accentColor }]}>
                  <Text style={styles.badgeText}>{newCount}</Text>
                </View>
              ) : null}
            </Pressable>
          )}
        </View>
      </View>

      {/* Compose Feedback Modal */}
      <Modal
        visible={composeOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setComposeOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Send Feedback</Text>
              <Pressable onPress={() => setComposeOpen(false)} hitSlop={10}>
                <Ionicons name="close" size={22} color={COLORS.textSecondary} />
              </Pressable>
            </View>

            <View style={styles.catRow}>
              {CATEGORIES.map((c) => {
                const active = category === c.key;
                return (
                  <Pressable
                    key={c.key}
                    onPress={() => setCategory(c.key)}
                    style={[
                      styles.catPill,
                      active && {
                        borderColor: accentColor,
                        backgroundColor: `${accentColor}22`,
                      },
                    ]}
                  >
                    <Ionicons
                      name={c.icon}
                      size={14}
                      color={active ? accentColor : COLORS.textSecondary}
                    />
                    <Text
                      style={[
                        styles.catText,
                        active && { color: accentColor },
                      ]}
                    >
                      {c.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.inputLabel}>Title</Text>
            <TextInput
              value={title}
              onChangeText={setTitle}
              placeholder={
                category === 'bug'
                  ? 'e.g. Timer paused when locking screen'
                  : category === 'feature'
                    ? 'e.g. Add custom interval builder'
                    : 'Short summary'
              }
              placeholderTextColor={COLORS.textMuted}
              maxLength={120}
              style={styles.input}
            />

            <Text style={styles.inputLabel}>Details</Text>
            <TextInput
              value={message}
              onChangeText={setMessage}
              placeholder="Tell us what happened or what you'd like to see..."
              placeholderTextColor={COLORS.textMuted}
              multiline
              numberOfLines={4}
              maxLength={2000}
              textAlignVertical="top"
              style={[styles.input, styles.textArea]}
            />

            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setComposeOpen(false)}
                style={styles.cancelBtn}
                disabled={submitting}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={() => void handleSubmit()}
                disabled={submitting}
                style={[
                  styles.submitBtn,
                  { backgroundColor: accentColor },
                  submitting && { opacity: 0.6 },
                ]}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color="#06120D" />
                ) : (
                  <Text style={styles.submitBtnText}>Submit</Text>
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Inbox / My Submissions Modal */}
      <Modal
        visible={inboxOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setInboxOpen(false)}
      >
        <View style={styles.inboxContainer}>
          <View style={styles.inboxHeader}>
            <View>
              <Text style={styles.inboxTitle}>
                {isAdmin ? 'Admin Feedback Inbox' : 'My Submitted Feedback'}
              </Text>
              <Text style={styles.inboxSub}>
                {items.length} item{items.length === 1 ? '' : 's'}
                {isAdmin ? ' across all fitness apps' : ''}
              </Text>
            </View>
            <Pressable onPress={() => setInboxOpen(false)} hitSlop={10}>
              <Ionicons name="close" size={24} color={COLORS.textPrimary} />
            </Pressable>
          </View>

          {isAdmin && (
            <View style={styles.filterRow}>
              {(['all', 'new', 'planned', 'done', 'archived'] as const).map(
                (st) => {
                  const active = statusFilter === st;
                  return (
                    <Pressable
                      key={st}
                      onPress={() => setStatusFilter(st)}
                      style={[
                        styles.filterPill,
                        active && {
                          borderColor: accentColor,
                          backgroundColor: `${accentColor}22`,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.filterPillText,
                          active && { color: accentColor },
                        ]}
                      >
                        {st === 'all' ? 'All' : STATUS_META[st].label}
                      </Text>
                    </Pressable>
                  );
                }
              )}
            </View>
          )}

          {loadingList && items.length === 0 ? (
            <View style={styles.emptyWrap}>
              <ActivityIndicator size="large" color={accentColor} />
            </View>
          ) : filteredItems.length === 0 ? (
            <View style={styles.emptyWrap}>
              <Text style={styles.emptyText}>No feedback items here yet.</Text>
            </View>
          ) : (
            <ScrollView
              style={styles.inboxScroll}
              contentContainerStyle={styles.inboxScrollContent}
            >
              {filteredItems.map((it) => {
                const stMeta = STATUS_META[it.status] ?? STATUS_META.new;
                const dateLabel = new Date(it.createdAt).toLocaleDateString(
                  undefined,
                  { month: 'short', day: 'numeric' }
                );
                return (
                  <View key={it.id} style={styles.itemCard}>
                    <View style={styles.itemTopRow}>
                      <View style={styles.itemPills}>
                        <View style={styles.appTag}>
                          <Text style={styles.appTagText}>
                            {APP_LABELS[it.appId] || it.appId}
                          </Text>
                        </View>
                        <View style={styles.catTag}>
                          <Text style={styles.catTagText}>
                            {it.category.toUpperCase()}
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.statusTag,
                            { backgroundColor: stMeta.bg },
                          ]}
                        >
                          <Text
                            style={[
                              styles.statusTagText,
                              { color: stMeta.color },
                            ]}
                          >
                            {stMeta.label}
                          </Text>
                        </View>
                      </View>
                      <Text style={styles.itemDate}>{dateLabel}</Text>
                    </View>

                    <Text style={styles.itemTitle}>{it.title}</Text>
                    <Text style={styles.itemBody}>{it.message}</Text>

                    {isAdmin && (
                      <View style={styles.itemMetaRow}>
                        <Text style={styles.itemMetaText} numberOfLines={1}>
                          {it.userName || it.userEmail || 'User'}
                          {it.platform ? ` · ${it.platform}` : ''}
                          {it.appVersion ? ` v${it.appVersion}` : ''}
                        </Text>
                      </View>
                    )}

                    {isAdmin && (
                      <View style={styles.adminControls}>
                        {(['new', 'planned', 'done', 'archived'] as const).map(
                          (st) => (
                            <Pressable
                              key={st}
                              disabled={busyId === it.id || it.status === st}
                              onPress={() => void handleStatusChange(it.id, st)}
                              style={[
                                styles.statusBtn,
                                it.status === st && {
                                  borderColor: STATUS_META[st].color,
                                  backgroundColor: STATUS_META[st].bg,
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.statusBtnText,
                                  it.status === st && {
                                    color: STATUS_META[st].color,
                                  },
                                ]}
                              >
                                {STATUS_META[st].label}
                              </Text>
                            </Pressable>
                          )
                        )}
                        <Pressable
                          disabled={busyId === it.id}
                          onPress={() => handleDelete(it)}
                          style={styles.deleteIconBtn}
                          hitSlop={6}
                        >
                          <Ionicons
                            name="trash-outline"
                            size={15}
                            color="#F43F5E"
                          />
                        </Pressable>
                      </View>
                    )}
                  </View>
                );
              })}
            </ScrollView>
          )}
        </View>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 14,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  cardTitleWrap: {
    flex: 1,
    gap: 3,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  cardSub: {
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.textSecondary,
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  primaryBtn: {
    flex: 1,
    minWidth: 140,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 12,
  },
  primaryBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#06120D',
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  secondaryBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  badge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#06120D',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.78)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 10,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  catRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 4,
  },
  catPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceSubtle,
  },
  catText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  input: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: COLORS.textPrimary,
  },
  textArea: {
    minHeight: 96,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 8,
  },
  cancelBtn: {
    paddingVertical: 11,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceSubtle,
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  submitBtn: {
    minWidth: 100,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11,
    paddingHorizontal: 18,
    borderRadius: 12,
  },
  submitBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#06120D',
  },
  inboxContainer: {
    flex: 1,
    backgroundColor: COLORS.bg,
    paddingTop: Platform.OS === 'android' ? 42 : 20,
  },
  inboxHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderColor: COLORS.border,
  },
  inboxTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  inboxSub: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  filterPill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  filterPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  inboxScroll: {
    flex: 1,
  },
  inboxScrollContent: {
    padding: 16,
    gap: 12,
    paddingBottom: 40,
  },
  emptyWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  emptyText: {
    fontSize: 14,
    color: COLORS.textSecondary,
  },
  itemCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 8,
  },
  itemTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  itemPills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    flex: 1,
  },
  appTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: COLORS.surfaceSubtle,
  },
  appTagText: {
    fontSize: 10,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  catTag: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: 'rgba(148, 163, 184, 0.14)',
  },
  catTagText: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  statusTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  statusTagText: {
    fontSize: 10,
    fontWeight: '800',
  },
  itemDate: {
    fontSize: 11,
    color: COLORS.textMuted,
  },
  itemTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  itemBody: {
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.textSecondary,
  },
  itemMetaRow: {
    paddingTop: 2,
  },
  itemMetaText: {
    fontSize: 11,
    color: COLORS.textMuted,
  },
  adminControls: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    paddingTop: 6,
    borderTopWidth: 1,
    borderColor: COLORS.border,
  },
  statusBtn: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
  },
  statusBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  deleteIconBtn: {
    marginLeft: 'auto',
    padding: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(244, 63, 94, 0.12)',
  },
});
