import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { t } from '../../lib/i18n';
import { getAt, parsePath, setAt } from '../settings/configui/schema';
import type { PaneHandle } from '../settings/GeneralPane';
import type {
  CoreConfigError,
  CoreConfigField,
  CoreConfigPayload,
  CoreConfigSection,
} from '../../types';

/* ------------------------------------------------------------------ helpers */

const EMPTY: { [key: string]: unknown } = {};

function joinPath(prefix: string, key: string): string {
  return prefix ? `${prefix}.${key}` : key;
}

function itemPath(prefix: string, index: number): string {
  return `${prefix}[${index}]`;
}

function stringify(value: unknown): string {
  if (value === undefined) return 'null';
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return 'null';
  }
}

function defaultFor(field: CoreConfigField): unknown {
  if (field.default !== undefined) return field.default;
  switch (field.kind) {
    case 'boolean':
      return false;
    case 'integer':
    case 'number':
      return 0;
    case 'tags':
    case 'list':
      return [];
    case 'object':
      return {};
    case 'json':
      return null;
    default:
      return '';
  }
}

function widthClass(field: CoreConfigField): string {
  if (field.width === 'full') return 'md:col-span-6';
  if (field.width === 'third') return 'md:col-span-2';
  return 'md:col-span-3';
}

function fieldErrors(errors: CoreConfigError[], path: string): CoreConfigError[] {
  return errors.filter(
    (error) => error.path === path || error.path.startsWith(`${path}.`) || error.path.startsWith(`${path}[`),
  );
}

function describeValue(field: CoreConfigField): string {
  if (field.kind === 'timeout') return t('corecfg_hint_timeout', '秒数，或“连接, 读取”两个数');
  if (field.kind === 'tags') return t('corecfg_hint_tags', '回车或逗号添加，退格删除');
  if (field.kind === 'password' && field.secret) return t('corecfg_hint_secret', '已保存的密钥不会显示；留空保持不变');
  return '';
}

/* ------------------------------------------------------------------ widgets */

function TagsInput({
  value,
  onChange,
  disabled,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}): ReactNode {
  const [draft, setDraft] = useState('');
  const add = (raw: string) => {
    const parts = raw.split(/[,，]/).map((part) => part.trim()).filter(Boolean);
    if (!parts.length) return;
    const next = [...value];
    parts.forEach((part) => {
      if (!next.includes(part)) next.push(part);
    });
    onChange(next);
    setDraft('');
  };
  return (
    <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-lg border border-border bg-field px-2 py-1.5 focus-within:border-accent">
      {value.map((tag) => (
        <span
          key={tag}
          className="inline-flex items-center gap-1 rounded-md bg-accent-soft px-2 py-0.5 text-xs text-accent-soft-foreground"
        >
          {tag}
          {!disabled && (
            <button
              type="button"
              className="text-accent/70 hover:text-accent"
              aria-label={`remove ${tag}`}
              onClick={() => onChange(value.filter((item) => item !== tag))}
            >
              ×
            </button>
          )}
        </span>
      ))}
      {!disabled && (
        <input
          value={draft}
          className="min-w-[6rem] flex-1 bg-transparent px-1 py-0.5 text-sm outline-none"
          placeholder={value.length ? '' : t('corecfg_add_tag', '添加…')}
          onChange={(event) => {
            const raw = event.target.value;
            if (/[,，]/.test(raw)) add(raw);
            else setDraft(raw);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              add(draft);
            } else if (event.key === 'Backspace' && !draft && value.length) {
              onChange(value.slice(0, -1));
            }
          }}
          onBlur={() => add(draft)}
        />
      )}
    </div>
  );
}

function JsonField({
  value,
  onChange,
  rows = 6,
  root,
  examples,
}: {
  value: unknown;
  onChange: (next: unknown) => void;
  rows?: number;
  root?: 'array' | 'object';
  examples?: { label: string; value: unknown }[];
}): ReactNode {
  const [text, setText] = useState(() => stringify(value));
  const [error, setError] = useState('');
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setText(stringify(value));
  }, [value]);

  const shapeError = (parsed: unknown): string => {
    if (root === 'array' && !Array.isArray(parsed)) {
      return t('corecfg_json_need_array', '这里需要一个 JSON 数组，每个元素是一个参数对象');
    }
    if (root === 'object' && (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed))) {
      return t('corecfg_json_need_object', '这里需要一个 JSON 对象');
    }
    return '';
  };

  const apply = (raw: string) => {
    setText(raw);
    if (!raw.trim()) {
      setError('');
      onChange(null);
      return;
    }
    try {
      const parsed = JSON.parse(raw);
      setError(shapeError(parsed));
      onChange(parsed);
    } catch (exc) {
      setError(String(exc).replace(/^JSON\.parse: /, ''));
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      {!!examples?.length && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] uppercase tracking-wide text-muted">
            {t('corecfg_examples', '示例')}
          </span>
          {examples.map((example) => (
            <button
              key={example.label}
              type="button"
              className="rounded-full border border-border bg-default px-2 py-0.5 font-mono text-[10px] text-muted transition hover:border-accent/60 hover:text-accent"
              onClick={() => apply(JSON.stringify(example.value, null, 2))}
            >
              {example.label}
            </button>
          ))}
        </div>
      )}
      <textarea
        value={text}
        rows={rows}
        spellCheck={false}
        className={`w-full resize-y rounded-lg border bg-field px-3 py-2 font-mono text-[12.5px] leading-relaxed outline-none focus:border-accent ${
          error ? 'border-danger' : 'border-border'
        }`}
        onFocus={() => {
          focused.current = true;
        }}
        onChange={(event) => apply(event.target.value)}
        onBlur={() => {
          focused.current = false;
          setText(stringify(value));
        }}
      />
      {error && <span className="text-[11px] text-danger">{t('corecfg_json_invalid', 'JSON 格式不正确：')}{error}</span>}
    </div>
  );
}

function TimeoutField({
  value,
  onChange,
}: {
  value: unknown;
  onChange: (next: unknown) => void;
}): ReactNode {
  const toText = (raw: unknown): string => {
    if (Array.isArray(raw)) return raw.join(', ');
    if (typeof raw === 'number') return String(raw);
    return '';
  };
  const [text, setText] = useState(() => toText(value));
  const focused = useRef(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!focused.current) setText(toText(value));
  }, [value]);

  const commit = (raw: string) => {
    const parts = raw.split(/[,，\s]+/).map((part) => part.trim()).filter(Boolean);
    if (!parts.length) {
      setError(t('corecfg_timeout_required', '请输入超时时间'));
      return;
    }
    const numbers = parts.map(Number);
    if (numbers.some((number) => !Number.isFinite(number) || number <= 0)) {
      setError(t('corecfg_timeout_invalid', '必须是正数，例如 10 或 10, 600'));
      return;
    }
    setError('');
    onChange(numbers.length === 1 ? numbers[0] : numbers.slice(0, 2));
  };

  return (
    <div className="flex flex-col gap-1">
      <input
        value={text}
        placeholder="10 / 10, 600"
        className={`w-full rounded-lg border bg-field px-3 py-2 text-sm outline-none focus:border-accent ${
          error ? 'border-danger' : 'border-border'
        }`}
        onFocus={() => {
          focused.current = true;
        }}
        onChange={(event) => {
          setText(event.target.value);
          setError('');
        }}
        onBlur={() => {
          focused.current = false;
          commit(text);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit(text);
        }}
      />
      {error && <span className="text-[11px] text-danger">{error}</span>}
    </div>
  );
}

function PasswordField({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
}): ReactNode {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input
        type={show ? 'text' : 'password'}
        value={value}
        placeholder={placeholder}
        spellCheck={false}
        className="w-full rounded-lg border border-border bg-field px-3 py-2 pr-10 font-mono text-[13px] outline-none focus:border-accent"
        onChange={(event) => onChange(event.target.value)}
      />
      <button
        type="button"
        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md px-1.5 py-1 text-[11px] text-muted hover:bg-surface-hover hover:text-foreground"
        onClick={() => setShow((prev) => !prev)}
      >
        {show ? t('corecfg_hide', '隐藏') : t('corecfg_show', '显示')}
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------- fields */

function FieldView({
  field,
  path,
  data,
  onChange,
  errors,
  secretSet,
}: {
  field: CoreConfigField;
  path: string;
  data: Record<string, unknown>;
  onChange: (next: Record<string, unknown>) => void;
  errors: CoreConfigError[];
  secretSet: Record<string, boolean>;
}): ReactNode {
  const raw = getAt(data, parsePath(path));
  const missing = raw === undefined;
  const value = missing ? defaultFor(field) : raw;
  const own = fieldErrors(errors, path);
  const update = (next: unknown) => onChange(setAt(data, parsePath(path), next) as Record<string, unknown>);

  if (field.kind === 'object') {
    const children = field.fields || [];
    return (
      <div className={`flex flex-col gap-3 rounded-xl border border-border bg-surface/60 p-3.5 ${widthClass(field)}`}>
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold">{field.label}</span>
          {own.length > 0 && <span className="text-[11px] text-danger">{own.length} {t('corecfg_problems', '项待修正')}</span>}
        </div>
        {field.description && <p className="text-[11px] leading-relaxed text-muted">{field.description}</p>}
        <div className="grid grid-cols-1 gap-x-4 gap-y-3 md:grid-cols-6">
          {children.map((child) => (
            <FieldView
              key={child.key}
              field={child}
              path={joinPath(path, child.key)}
              data={data}
              onChange={onChange}
              errors={errors}
              secretSet={secretSet}
            />
          ))}
        </div>
      </div>
    );
  }

  if (field.kind === 'list') {
    const items = Array.isArray(value) ? value : [];
    const children = field.item_fields || [];
    const addItem = () => {
      const draft: Record<string, unknown> = {};
      children.forEach((child) => {
        draft[child.key] = defaultFor(child);
      });
      update([...items, draft]);
    };
    return (
      <div className={`flex flex-col gap-3 ${widthClass(field)}`}>
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold">{field.label}</span>
          <button
            type="button"
            className="rounded-lg border border-border px-2.5 py-1 text-[11px] text-muted transition hover:border-accent/50 hover:text-accent"
            onClick={addItem}
          >
            + {t('corecfg_add_item', '添加一项')}
          </button>
        </div>
        {field.description && <p className="text-[11px] leading-relaxed text-muted">{field.description}</p>}
        {items.length === 0 && (
          <div className="rounded-xl border border-dashed border-border px-3 py-6 text-center text-xs text-muted">
            {t('corecfg_list_empty', '还没有条目')}
          </div>
        )}
        {items.map((item, index) => (
          <div key={index} className="rounded-xl border border-border bg-surface/60 p-3.5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium uppercase tracking-wide text-muted">
                {t('corecfg_item_n', '条目')} {index + 1}
              </span>
              <button
                type="button"
                className="rounded-lg px-2 py-1 text-[11px] text-danger transition hover:bg-danger-soft"
                onClick={() => update(items.filter((_, current) => current !== index))}
              >
                {t('corecfg_remove', '删除')}
              </button>
            </div>
            <div className="grid grid-cols-1 gap-x-4 gap-y-3 md:grid-cols-6">
              {children.map((child) => (
                <FieldView
                  key={child.key}
                  field={child}
                  path={`${itemPath(path, index)}.${child.key}`}
                  data={data}
                  onChange={onChange}
                  errors={errors}
                  secretSet={secretSet}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  }

  let control: ReactNode;
  switch (field.kind) {
    case 'textarea':
      control = (
        <textarea
          value={String(value ?? '')}
          rows={field.rows || 4}
          spellCheck={false}
          className="w-full resize-y rounded-lg border border-border bg-field px-3 py-2 text-sm leading-relaxed outline-none focus:border-accent"
          onChange={(event) => update(event.target.value)}
        />
      );
      break;
    case 'password':
      control = (
        <PasswordField
          value={String(value ?? '')}
          placeholder={secretSet[path] ? t('corecfg_secret_set', '已设置，留空保持不变') : field.placeholder}
          onChange={(next) => update(next)}
        />
      );
      break;
    case 'integer':
    case 'number':
      control = (
        <input
          type="number"
          value={value === null || value === undefined ? '' : String(value)}
          min={field.min}
          max={field.max}
          step={field.step ?? (field.kind === 'integer' ? 1 : 'any')}
          className="w-full rounded-lg border border-border bg-field px-3 py-2 text-sm outline-none focus:border-accent"
          onChange={(event) => {
            const rawValue = event.target.value;
            if (rawValue === '') update(null);
            else update(field.kind === 'integer' ? Math.trunc(Number(rawValue)) : Number(rawValue));
          }}
        />
      );
      break;
    case 'boolean':
      control = (
        <button
          type="button"
          role="switch"
          aria-checked={!!value}
          className="inline-flex items-center gap-2"
          onClick={() => update(!value)}
        >
          <span className={`relative h-5 w-9 rounded-full transition-colors ${value ? 'bg-accent' : 'bg-default'}`}>
            <span
              className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${
                value ? 'left-[18px]' : 'left-0.5'
              }`}
            />
          </span>
          <span className="text-xs text-muted">{value ? t('corecfg_on', '开启') : t('corecfg_off', '关闭')}</span>
        </button>
      );
      break;
    case 'select':
      control = (
        <select
          value={String(value ?? '')}
          className="w-full rounded-lg border border-border bg-field px-3 py-2 text-sm outline-none focus:border-accent"
          onChange={(event) => update(event.target.value)}
        >
          {(field.allow_empty || field.choices?.some((choice) => choice.value === '')) && (
            <option value="">—</option>
          )}
          {(field.choices || []).map((choice) => (
            <option key={choice.value} value={choice.value}>
              {choice.label}
            </option>
          ))}
        </select>
      );
      break;
    case 'tags':
      control = (
        <TagsInput
          value={Array.isArray(value) ? value.map((item) => String(item)) : []}
          onChange={(next) => update(next)}
        />
      );
      break;
    case 'json':
      control = (
        <JsonField
          value={value}
          rows={field.rows || 6}
          root={field.json_root}
          examples={field.examples}
          onChange={(next) => update(next)}
        />
      );
      break;
    case 'timeout':
      control = <TimeoutField value={value} onChange={(next) => update(next)} />;
      break;
    default:
      control = (
        <input
          value={String(value ?? '')}
          placeholder={field.placeholder}
          spellCheck={false}
          className="w-full rounded-lg border border-border bg-field px-3 py-2 text-sm outline-none focus:border-accent"
          onChange={(event) => update(event.target.value)}
        />
      );
  }

  const hint = field.description || describeValue(field);
  return (
    <label className={`flex min-w-0 flex-col gap-1.5 ${widthClass(field)}`}>
      <span className="flex items-center gap-1.5 text-xs font-medium">
        {field.label}
        {field.required && <span className="text-danger">*</span>}
        {field.secret && <span className="rounded bg-default px-1.5 py-0.5 text-[10px] text-muted">secret</span>}
      </span>
      {control}
      {hint && <span className="text-[11px] leading-relaxed text-muted">{hint}</span>}
      {own.map((error, index) => (
        <span key={index} className="text-[11px] leading-relaxed text-danger">
          {error.message}
        </span>
      ))}
    </label>
  );
}

/* --------------------------------------------------------------------- pane */

function filterWarnings(result: {
  warnings?: CoreConfigError[];
  unknown_keys?: string[];
}): CoreConfigError[] {
  // Unknown top-level keys already have their own banner; do not repeat them.
  const unknown = new Set(result.unknown_keys || []);
  return (result.warnings || []).filter((warning) => !unknown.has(warning.path));
}

export const CoreConfigEditor = forwardRef<
  PaneHandle,
  { onStatus: (msg: string, kind?: string) => void }
>(function CoreConfigEditor({ onStatus }, ref): ReactNode {
  const [payload, setPayload] = useState<CoreConfigPayload | null>(null);
  const [data, setData] = useState<Record<string, unknown>>(EMPTY);
  const [original, setOriginal] = useState('{}');
  const [errors, setErrors] = useState<CoreConfigError[]>([]);
  const [warnings, setWarnings] = useState<CoreConfigError[]>([]);
  const [banner, setBanner] = useState('');
  const [active, setActive] = useState('');
  const [saving, setSaving] = useState(false);

  const dirty = useMemo(() => JSON.stringify(data) !== original, [data, original]);

  const load = useCallback(async () => {
    onStatus(t('corecfg_loading', '正在读取核心配置…'));
    try {
      const res = await fetch('/api/admin/core-config', { cache: 'no-store' });
      const result: CoreConfigPayload = await res.json();
      if (!result.success) {
        onStatus(t('corecfg_load_failed', '读取核心配置失败'), 'err');
        return;
      }
      setPayload(result);
      setData(result.data || {});
      setOriginal(JSON.stringify(result.data || {}));
      setErrors([]);
      setWarnings(filterWarnings(result));
      setBanner('');
      setActive(result.schema.sections[0]?.id || '');
      onStatus(result.path || 'config.json');
    } catch (error) {
      onStatus(String(error), 'err');
    }
  }, [onStatus]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = useCallback(async () => {
    if (!payload || saving) return;
    setSaving(true);
    setBanner('');
    onStatus(t('corecfg_saving', '正在校验并保存核心配置…'));
    try {
      const res = await fetch('/api/admin/core-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data }),
      });
      const result: CoreConfigPayload & { error?: string; note?: string } = await res.json();
      if (!result.success) {
        setErrors(result.errors || []);
        setWarnings(filterWarnings(result));
        setBanner(result.error || t('corecfg_save_failed', '保存失败'));
        if (result.data) {
          setData(result.data);
          setOriginal(JSON.stringify(result.data));
        }
        onStatus(result.error || t('corecfg_save_failed', '保存失败'), 'err');
        return;
      }
      setPayload((prev) => (prev ? { ...prev, ...result, schema: result.schema || prev.schema } : result));
      setData(result.data || {});
      setOriginal(JSON.stringify(result.data || {}));
      setErrors([]);
      setWarnings(filterWarnings(result));
      setBanner('');
      onStatus(result.note || t('corecfg_saved', '核心配置已保存'), 'ok');
    } catch (error) {
      setBanner(String(error));
      onStatus(String(error), 'err');
    } finally {
      setSaving(false);
    }
  }, [data, onStatus, payload, saving]);

  useImperativeHandle(ref, () => ({
    save: () => {
      void save();
    },
    reset: () => {
      try {
        const restored = JSON.parse(original);
        setData(restored);
        setErrors([]);
        setBanner('');
        onStatus(t('settings_reset_done', '已撤销未保存的修改'));
      } catch {
        onStatus(t('corecfg_reset_failed', '重置失败'), 'err');
      }
    },
  }));

  const sections: CoreConfigSection[] = payload?.schema.sections || [];
  const current = sections.find((section) => section.id === active) || sections[0];
  const sectionErrorCount = (section: CoreConfigSection) =>
    errors.filter((error) => {
      const prefix = section.prefix || '';
      return !prefix || error.path === prefix || error.path.startsWith(`${prefix}.`) || error.path.startsWith(`${prefix}[`);
    }).length;
  const totalErrors = errors.length;

  if (!payload) {
    return (
      <div className="flex h-full items-center justify-center gap-2 text-sm text-muted">
        <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-border border-t-accent" />
        {t('corecfg_loading', '正在读取核心配置…')}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <aside className="shrink-0 border-b border-separator p-3 md:w-52 md:border-b-0 md:border-r">
          <div className="mb-2 hidden px-1 text-[11px] font-semibold uppercase tracking-wide text-muted md:block">
            {t('corecfg_sections', '配置分组')}
          </div>
          <div className="flex gap-1.5 overflow-x-auto pb-1 md:flex-col md:overflow-visible md:pb-0">
            {sections.map((section) => {
              const count = sectionErrorCount(section);
              return (
                <button
                  key={section.id}
                  type="button"
                  className={`flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-left text-sm transition md:w-full ${
                    current?.id === section.id
                      ? 'bg-accent-soft text-accent-soft-foreground shadow-sm shadow-accent/10'
                      : 'text-muted hover:bg-surface-hover'
                  }`}
                  onClick={() => setActive(section.id)}
                >
                  <span className="text-base leading-none">{section.icon || '•'}</span>
                  <span className="truncate">{section.title}</span>
                  {count > 0 && (
                    <span className="ml-auto rounded-full bg-danger-soft px-1.5 py-0.5 text-[10px] text-danger">
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <div className="mt-3 hidden rounded-xl border border-border bg-surface/60 px-3 py-2 text-[11px] leading-relaxed text-muted md:block">
            <div className="mb-1 flex items-center gap-1.5 font-medium text-foreground">
              <span className="text-accent">✓</span>
              {t('corecfg_strict', '严格 schema')}
            </div>
            {payload.schema.note}
          </div>
        </aside>

        <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-5">
          <div className="mx-auto flex max-w-4xl flex-col gap-4">
            {banner && (
              <div className="rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-xs text-danger">
                {banner}
              </div>
            )}
            {totalErrors > 0 && (
              <div className="rounded-xl border border-warning/30 bg-warning-soft px-3.5 py-2.5 text-xs text-warning">
                {t('corecfg_error_count', '有 {n} 个字段未通过校验，修正后即可保存。').replace('{n}', String(totalErrors))}
              </div>
            )}
            {!!warnings.length && (
              <div className="rounded-xl border border-warning/25 bg-warning-soft/60 px-3.5 py-2.5 text-[11px] leading-relaxed text-warning">
                <div className="mb-1 flex items-center gap-1.5 text-xs font-medium">
                  <span>💡</span>
                  {t('corecfg_warning_title', '可以保存，但这里有几点值得确认')}
                </div>
                <ul className="space-y-1">
                  {warnings.slice(0, 8).map((warning, index) => (
                    <li key={`${warning.path}-${index}`} className="flex min-w-0 gap-1.5">
                      {warning.path && (
                        <code className="shrink-0 rounded bg-background/40 px-1 font-mono text-[10px]">
                          {warning.path}
                        </code>
                      )}
                      <span className="min-w-0">{warning.message}</span>
                    </li>
                  ))}
                </ul>
                {warnings.length > 8 && (
                  <div className="mt-1 text-[10px] opacity-80">
                    {t('corecfg_warning_more', '还有 {n} 条提示未显示。').replace('{n}', String(warnings.length - 8))}
                  </div>
                )}
              </div>
            )}
            {!!payload.unknown_keys.length && (
              <div className="rounded-xl border border-border bg-surface px-3.5 py-2.5 text-[11px] leading-relaxed text-muted">
                {t('corecfg_unknown', '未识别的顶层键会原样保留：')}
                <span className="ml-1 font-mono text-foreground">{payload.unknown_keys.join(', ')}</span>
              </div>
            )}

            {current && (
              <section className="flex flex-col gap-4">
                <header className="flex items-start gap-3 rounded-2xl border border-accent/25 bg-gradient-to-br from-accent/12 via-accent/5 to-transparent p-4">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-lg">
                    {current.icon || '⚙️'}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold">{current.title}</h3>
                      {dirty && (
                        <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[10px] text-warning">
                          {t('corecfg_unsaved', '未保存')}
                        </span>
                      )}
                    </div>
                    {current.description && (
                      <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{current.description}</p>
                    )}
                  </div>
                </header>

                <div className="rounded-2xl border border-border bg-surface p-4">
                  <div className="grid grid-cols-1 gap-x-4 gap-y-4 md:grid-cols-6">
                    {current.fields.map((field) => (
                      <FieldView
                        key={field.key}
                        field={field}
                        path={joinPath(current.prefix || '', field.key)}
                        data={data}
                        onChange={setData}
                        errors={errors}
                        secretSet={payload.has_secret}
                      />
                    ))}
                  </div>
                </div>
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});
