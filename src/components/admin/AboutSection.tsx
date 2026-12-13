import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button } from '@heroui/react';
import { t } from '../../lib/i18n';
import { renderMarkdown } from '../chat/Markdown';
import { restartServer } from '../../lib/serverControl';
import { AdminModal, Badge, Card } from './ui';
import type { AdminOverview, UpdateCheck, UpdateStatus } from '../../types';

type Phase = 'idle' | 'checking' | 'available' | 'updating' | 'done' | 'error';

function Spinner({ light = false }: { light?: boolean }): ReactNode {
  return (
    <span
      className={`inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 ${
        light ? 'border-white/40 border-t-white' : 'border-border border-t-accent'
      }`}
    />
  );
}

function VersionChip({ label, value, accent = false }: { label: string; value: string; accent?: boolean }): ReactNode {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${
        accent ? 'bg-accent text-accent-foreground shadow-sm shadow-accent/30' : 'bg-surface text-muted'
      }`}
    >
      <span className={accent ? 'opacity-70' : 'text-[10px] uppercase tracking-wide opacity-70'}>{label}</span>
      <span className="font-mono">{value || '—'}</span>
    </span>
  );
}

function Progress({ value }: { value: number }): ReactNode {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-default">
      <div
        className="h-full rounded-full bg-gradient-to-r from-accent/70 via-accent to-accent/80 transition-[width] duration-500"
        style={{ width: `${Math.max(4, Math.min(100, value))}%` }}
      />
    </div>
  );
}

export function AboutSection(): ReactNode {
  const [app, setApp] = useState<AdminOverview['app'] | null>(null);
  const [phase, setPhase] = useState<Phase>('checking');
  const [check, setCheck] = useState<UpdateCheck | null>(null);
  const [checkError, setCheckError] = useState('');
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const restartSent = useRef(false);

  useEffect(() => {
    fetch('/api/admin/overview')
      .then((r) => r.json())
      .then((d) => {
        if (d.success) setApp(d.app);
      })
      .catch(() => undefined);
  }, []);

  const runCheck = useCallback(async (force = false, auto = false) => {
    if (!force) setPhase((prev) => (prev === 'idle' || prev === 'error' ? 'checking' : prev));
    else setPhase('checking');
    setCheckError('');
    try {
      const res = await fetch(`/api/admin/update/check${force ? '?force=1' : ''}`, { cache: 'no-store' });
      const data: UpdateCheck = await res.json();
      setCheck(data);
      if (!data.success) {
        setCheckError(data.error || t('admin_update_check_failed', '检查更新失败'));
        if (!auto) setPhase('error');
        else setPhase('idle');
        return;
      }
      if (data.update_available) {
        setPhase('available');
        setOpen(true);
      } else {
        setPhase('idle');
      }
    } catch (error) {
      setCheckError(String(error));
      if (!auto) setPhase('error');
      else setPhase('idle');
    }
  }, []);

  useEffect(() => {
    void runCheck(false, true);
  }, [runCheck]);

  // Poll the background updater while it runs.
  useEffect(() => {
    if (phase !== 'updating') return undefined;
    let cancelled = false;
    const timer = window.setInterval(async () => {
      try {
        const res = await fetch('/api/admin/update/status', { cache: 'no-store' });
        const data: UpdateStatus = await res.json();
        if (cancelled) return;
        setStatus(data);
        if (data.status === 'success') {
          setPhase('done');
          window.clearInterval(timer);
          if (!restartSent.current) {
            restartSent.current = true;
            window.setTimeout(() => {
              void restartServer();
            }, 1100);
          }
        } else if (data.status === 'error') {
          setPhase('error');
          window.clearInterval(timer);
        }
      } catch {
        /* one failed poll is fine; the next one retries */
      }
    }, 900);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [phase]);

  const startUpdate = useCallback(async () => {
    setPhase('updating');
    setStatus(null);
    restartSent.current = false;
    try {
      const res = await fetch('/api/admin/update/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ from_version: check?.current.version || '' }),
      });
      const data = await res.json();
      if (!data.success) {
        setCheckError(data.error || t('admin_update_apply_failed', '启动更新失败'));
        setPhase('error');
        return;
      }
      setStatus(data as UpdateStatus);
    } catch (error) {
      setCheckError(String(error));
      setPhase('error');
    }
  }, [check]);

  const closeModal = useCallback(() => {
    if (phase === 'updating' || phase === 'done') return;
    setOpen(false);
    if (phase === 'error') setPhase('available');
  }, [phase]);

  const changelogHtml = useMemo(
    () => renderMarkdown(check?.changelog || ''),
    [check?.changelog],
  );

  const latestLabel = check?.latest.version || check?.latest.tag || check?.latest.short_commit || '—';
  const currentLabel = check?.current.version
    ? `v${check.current.version}`
    : app?.version
      ? `v${app.version}`
      : '—';
  const updateFound = !!check?.update_available;
  const progress = status?.progress ?? 4;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4 p-3 sm:p-5">
      <Card>
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-accent to-accent/70 text-xl text-accent-foreground shadow-lg shadow-accent/30">
            ◆
          </span>
          <div>
            <div className="text-lg font-semibold">Chiyuki Agent</div>
            <div className="text-xs text-muted">
              {t('admin_about_tagline', '带推理摘要与可扩展插件系统的本地 AI 智能体')}
            </div>
          </div>
          <span className="ml-auto rounded-full bg-default px-3 py-1 text-xs text-muted">
            v{app?.version || '—'}
          </span>
        </div>
      </Card>

      <Card
        title={t('admin_update_title', '软件更新')}
        description={t('admin_update_desc', '从 GitHub 检查新版本，确认后可自动拉取代码并重建前端。')}
        actions={
          <Button
            size="sm"
            variant={updateFound ? 'primary' : 'secondary'}
            isDisabled={phase === 'checking' || phase === 'updating'}
            onPress={() => void runCheck(true)}
          >
            <span className="flex items-center gap-2">
              {phase === 'checking' ? <Spinner /> : <span aria-hidden>⟳</span>}
              {t('admin_update_check', '检查更新')}
            </span>
          </Button>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <VersionChip label={t('admin_update_current', '当前')} value={currentLabel} />
            {check?.current.short_commit && (
              <span className="rounded-full bg-surface px-2.5 py-1 font-mono text-[11px] text-muted">
                {check.current.branch || 'main'}@{check.current.short_commit}
              </span>
            )}
            {check?.current.dirty && (
              <Badge tone="danger">{t('admin_update_dirty', '有本地改动')}</Badge>
            )}
            {updateFound && (
              <>
                <span className="text-muted" aria-hidden>→</span>
                <VersionChip label={t('admin_update_latest', '最新')} value={latestLabel} accent />
                <Badge tone="success">{t('admin_update_available', '有新版本')}</Badge>
              </>
            )}
            {!updateFound && phase === 'idle' && check?.success && (
              <Badge tone="success">{t('admin_update_latest_badge', '已是最新')}</Badge>
            )}
          </div>

          {phase === 'checking' && (
            <div className="flex items-center gap-2 text-xs text-muted">
              <Spinner />
              {t('admin_update_checking', '正在检查 GitHub…')}
            </div>
          )}
          {checkError && (
            <div className="rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger">
              {checkError}
            </div>
          )}
          {updateFound && phase !== 'error' && (
            <button
              type="button"
              className="flex items-center justify-between gap-3 rounded-xl border border-accent/30 bg-accent-soft/60 px-3.5 py-2.5 text-left transition hover:border-accent/60"
              onClick={() => setOpen(true)}
            >
              <span className="text-xs text-accent-soft-foreground">
                {t('admin_update_view', '查看更新日志并立即更新')}
              </span>
              <span className="text-accent" aria-hidden>→</span>
            </button>
          )}
          {check?.checked_at && phase !== 'checking' && (
            <div className="text-[11px] text-muted">
              {t('admin_update_checked_at', '上次检查：')}
              {new Date(check.checked_at * 1000).toLocaleString()}
              {check.cached ? ` · ${t('admin_update_cached', '已缓存')}` : ''}
            </div>
          )}
        </div>
      </Card>

      <Card title={t('admin_overview_system', '系统信息')}>
        <dl className="flex flex-col gap-2 text-sm">
          {[
            [t('admin_info_version', '版本'), app?.version],
            [t('admin_info_python', 'Python'), app?.python],
            [t('admin_info_platform', '系统'), app?.platform],
            [t('admin_info_language', '语言'), app?.language],
            [t('admin_info_root', '项目根目录'), app?.project_root],
            [t('admin_info_config', '配置文件'), app?.config_path],
          ].map(([label, value]) => (
            <div key={label} className="flex items-start gap-3">
              <dt className="w-24 shrink-0 text-xs text-muted">{label}</dt>
              <dd className="min-w-0 flex-1 break-all font-mono text-[13px]">{value || '—'}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <Card title={t('admin_about_links', '相关文档')}>
        <ul className="flex flex-col gap-1.5 text-sm">
          <li>
            <a className="text-accent hover:underline" href="/" target="_blank" rel="noreferrer">
              {t('admin_about_chat', '返回聊天界面')}
            </a>
          </li>
          <li>
            <a
              className="text-accent hover:underline"
              href={`https://github.com/${check?.current.repo || 'GraduateDust800/Chiyuki_Agent'}`}
              target="_blank"
              rel="noreferrer"
            >
              {t('admin_update_github', '在 GitHub 上查看项目')}
            </a>
          </li>
          <li className="text-muted">{t('admin_about_docs_hint', '插件开发指南见项目内 docs/plugin-development.md')}</li>
        </ul>
      </Card>

      <AdminModal
        open={open}
        onClose={closeModal}
        size="lg"
        title={t('admin_update_modal_title', '软件更新')}
        footer={
          phase === 'updating' || phase === 'done' ? (
            <div className="flex w-full items-center justify-center gap-2 text-xs text-muted">
              <Spinner />
              {phase === 'done'
                ? t('admin_update_restarting', '更新完成，正在重启服务…')
                : t('admin_update_running', '更新进行中，请不要关闭页面')}
            </div>
          ) : phase === 'error' ? (
            <div className="flex w-full justify-end gap-2">
              <Button size="sm" variant="secondary" onPress={() => setOpen(false)}>
                {t('admin_update_close', '关闭')}
              </Button>
              <Button size="sm" onPress={() => void startUpdate()}>
                {t('admin_update_retry', '重试')}
              </Button>
            </div>
          ) : (
            <div className="flex w-full justify-end gap-2">
              <Button size="sm" variant="secondary" onPress={() => setOpen(false)}>
                {t('admin_update_later', '稍后')}
              </Button>
              <Button size="sm" onPress={() => void startUpdate()}>
                {t('admin_update_now', '立即更新')}
              </Button>
            </div>
          )
        }
      >
        <div className="flex flex-col gap-4">
          <div className="relative overflow-hidden rounded-2xl border border-accent/25 bg-gradient-to-br from-accent/15 via-accent/5 to-transparent p-5">
            <div className="pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-accent/20 blur-2xl" />
            <div className="relative flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-accent text-lg text-accent-foreground shadow-lg shadow-accent/30">
                ⇧
              </span>
              <div className="min-w-0">
                <div className="text-base font-semibold">
                  {phase === 'error'
                    ? t('admin_update_failed_title', '更新失败')
                    : t('admin_update_found_title', '发现新版本')}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <VersionChip label={t('admin_update_current', '当前')} value={currentLabel} />
                  <span className="text-muted" aria-hidden>→</span>
                  <VersionChip label={t('admin_update_latest', '最新')} value={latestLabel} accent />
                </div>
                {check?.latest.published_at && (
                  <div className="mt-2 text-[11px] text-muted">
                    {t('admin_update_published', '发布时间：')}
                    {new Date(check.latest.published_at).toLocaleString()}
                  </div>
                )}
              </div>
            </div>
          </div>

          {(phase === 'available' || phase === 'error') && (
            <>
              {checkError && (
                <div className="rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger">
                  {checkError}
                </div>
              )}
              <div>
                <div className="mb-2 flex items-center gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-muted">
                    {t('admin_update_changelog', '更新日志')}
                  </span>
                  {check?.source && (
                    <span className="rounded-full bg-default px-2 py-0.5 text-[10px] text-muted">
                      {check.source}
                    </span>
                  )}
                </div>
                <div
                  className="markdown-body max-h-[42dvh] overflow-y-auto rounded-xl border border-border bg-background/60 p-4 text-sm"
                  dangerouslySetInnerHTML={{ __html: changelogHtml }}
                />
                {check?.latest.url && (
                  <a
                    className="mt-2 inline-block text-xs text-accent hover:underline"
                    href={check.latest.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {t('admin_update_release_page', '打开发布页面')}
                  </a>
                )}
              </div>
              <p className="rounded-xl border border-border bg-surface px-3 py-2 text-[11px] leading-relaxed text-muted">
                {t(
                  'admin_update_warning',
                  '更新会执行 git pull、同步 Python 依赖并重新构建 WebUI；完成后程序会自动重启。若有本地未提交的改动，可能会失败。',
                )}
              </p>
            </>
          )}

          {(phase === 'updating' || phase === 'done') && (
            <div className="flex flex-col gap-3">
              <Progress value={phase === 'done' ? 100 : progress} />
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium">
                  {phase === 'done'
                    ? t('admin_update_done', '更新完成')
                    : status?.step || t('admin_update_preparing', '准备更新…')}
                </span>
                <span className="font-mono text-muted">{phase === 'done' ? '100' : progress}%</span>
              </div>
              {status?.step && phase === 'updating' && (
                <div className="rounded-lg border border-border bg-surface px-3 py-2 text-[11px] text-muted">
                  {status.step}
                </div>
              )}
              {!!status?.log?.length && (
                <details open className="rounded-xl border border-border bg-background/60">
                  <summary className="cursor-pointer select-none px-3 py-2 text-[11px] text-muted">
                    {t('admin_update_log', '更新日志输出')}
                  </summary>
                  <pre className="max-h-40 overflow-auto px-3 pb-3 font-mono text-[11px] leading-relaxed text-muted">
                    {status.log.slice(-40).join('\n')}
                  </pre>
                </details>
              )}
              {phase === 'done' && (
                <div className="rounded-xl border border-success/30 bg-success-soft px-3 py-2 text-xs text-success">
                  {t('admin_update_restarting', '更新完成，正在重启服务…')}
                </div>
              )}
            </div>
          )}
        </div>
      </AdminModal>
    </div>
  );
}
