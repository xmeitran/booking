import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Avatar } from '@/components/ui';
import { creatorSources } from '@/lib/koc/dataSources';
import { jobCode } from '@/lib/booking/jobs';
import { db } from '@/lib/db';
import { fmtDate, fmtNum, fmtPct, fmtShort, fmtVnd } from '@/lib/format';
import { bookingsOf, collabSummary, gmvLabel, profileInsights, USD_VND } from '@/lib/koc/kocInsights';
import { dupKey } from '@/lib/booking/listing';
import { jobScope, scopeOf } from '@/lib/auth/scope';
import { can, requireUser } from '@/lib/auth/session';
import { addNote, closeFollowUp, mergeKoc } from '../actions';
import { ALL_BRANDS_SCOPE, isCoop, legalProfilesOf, reviewSummary, VERDICTS, type LegalType } from '@/lib/koc/kocDirectory';
import { LegalDialog, LegalSection } from './legal';
import { airResult, roiOf } from '@/lib/warehouse/bookingResults';
import { koLabel, METRIC_INPUTS, STAGES, STALE_DAYS, type KocMetrics, type Stage } from '@/lib/matching/spec';


export default async function KocPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ merge?: string; lp?: string; type?: string; reveal?: string }> }) {
  const me = await requireUser();
  const { id } = await params;
  const { merge, lp, type, reveal } = await searchParams;
  const koc = await db.koc.findUnique({ where: { id }, include: { pic: true, aliases: { select: { handle: true } }, legalProfiles: true, reviews: { select: { verdict: true, brand: true, createdAt: true } }, _count: { select: { jobs: true } } } });
  if (!koc) notFound();

  const canEdit = can(me, 'koc.edit');
  const canSee = can(me, 'koc.bank');
  // Chung chủ / MCN: KOC khác trùng SĐT, email hoặc CCCD / MST (như chip ở Danh bạ).
  const owners = [koc.phone && { phone: koc.phone }, koc.email && { email: { equals: koc.email, mode: 'insensitive' as const } }, koc.idNumber && { idNumber: koc.idNumber }].filter((x) => !!x);
  const [sharedCount, bankRows] = await Promise.all([
    owners.length ? db.koc.count({ where: { id: { not: koc.id }, OR: owners } }) : 0,
    canEdit && canSee && lp ? db.koc.findMany({ where: { bankName: { not: null } }, distinct: ['bankName'], select: { bankName: true }, orderBy: { bankName: 'asc' } }) : [],
  ]);
  const [byHandle, sources, history, notes, jobs, twins, matches] = await Promise.all([
    bookingsOf([koc.handle]),
    creatorSources(koc.handle),
    db.kocSnapshot.findMany({ where: { kocId: koc.id }, orderBy: { at: 'desc' }, take: 12 }),
    db.kocNote.findMany({ where: { kocId: koc.id }, include: { author: true }, orderBy: { createdAt: 'desc' }, take: 50 }),
    db.job.findMany({ where: { kocId: koc.id, AND: [jobScope(await scopeOf(me))] }, include: { brand: { select: { name: true } } }, orderBy: { number: 'desc' } }),
    // Hồ sơ có thể là cùng KOC (Lark ghi ID kênh khác nhau): cùng 3 ký tự đầu rồi so khoá bỏ dấu / dấu cách / số cuối.
    // ID chỉ có số / ký tự đặc biệt: khoá rỗng sẽ khớp mọi KOC, bỏ qua.
    dupKey(koc.handle).length < 3 ? Promise.resolve([]) : db.koc.findMany({
      where: { id: { not: koc.id }, handle: { startsWith: dupKey(koc.handle).slice(0, 3) } },
      select: { id: true, handle: true, name: true, bookingCount: true, kl: true, klAuto: true },
    }).then((list) => list.filter((k) => dupKey(k.handle) === dupKey(koc.handle))),
    // Lịch sử Creator matching: đợt nào, đến bước nào, bị loại vì mã nào (doc: "ghi tiêu chí gây loại vào lịch sử KOC").
    db.matchCandidate.findMany({
      where: { OR: [{ kocId: koc.id }, { handle: koc.handle, platform: koc.platform }] }, orderBy: { updatedAt: 'desc' }, take: 30,
      select: { id: true, stage: true, tier: true, total: true, rejectCode: true, reason: true, knockouts: true, updatedAt: true, brief: { select: { id: true, name: true, brand: true } } },
    }),
  ]);
  // Tỷ lệ nghiệm thu đạt ngay lần đầu: lấy kết quả nghiệm thu đầu tiên của mỗi job trong lịch sử thay đổi.
  const reviews = jobs.length
    ? await db.auditLog.findMany({ where: { entity: 'Job', entityId: { in: jobs.map((j) => j.id) }, action: { startsWith: 'Nghiệm thu:' } }, orderBy: { at: 'asc' } })
    : [];
  const firstReview = new Map<string, string>();
  for (const r of reviews) if (!firstReview.has(r.entityId)) firstReview.set(r.entityId, r.action.replace('Nghiệm thu: ', ''));
  const reviewed = [...firstReview.values()];
  const firstPass = reviewed.filter((x) => x === 'Đạt').length;
  const nextFollow = notes.filter((n) => n.followUpAt && !n.doneAt).sort((a, b) => +a.followUpAt! - +b.followUpAt!)[0];
  const today = new Date(new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }) + 'T23:59:59+07:00');
  const bookings = byHandle.get(koc.handle) ?? [];
  const collab = collabSummary(bookings);
  const p = profileInsights(koc.ttsProfile);
  const kl = koc.kl ?? collab.kl;
  const accountType = bookings.find((b) => b.extra?.accountType && b.extra.accountType !== 'null')?.extra.accountType ?? null;
  const saved = koc.legalProfiles.map((x) => ({ ...x, legalType: x.legalType as LegalType }));
  const profiles = legalProfilesOf(saved, koc, accountType);
  const nextNo = koc.legalProfiles.length ? Math.max(...koc.legalProfiles.map((x) => Number(x.code.replace(/\D/g, '')) || 0)) + 1 : profiles.length ? 2 : 1;
  const lpProfile = lp === 'legacy' ? profiles.find((x) => !x.id) ?? null : lp && lp !== 'new' ? saved.find((x) => x.id === lp) ?? null : null;
  const rs = reviewSummary(koc.reviews);
  const coop = isCoop({ bookingCount: koc.bookingCount, jobs: koc._count.jobs, coopConfirmed: koc.coopConfirmed });

  // Độ đầy đủ hồ sơ: 5 nhóm thông tin theo yêu cầu chuẩn hoá KOC.
  const groups = [
    ['Số liệu TikTok', Boolean(koc.statsAt)],
    ['Khung lương (KL)', Boolean(kl)],
    ['Liên hệ', Boolean(koc.phone || koc.zalo || koc.email)],
    ['Nhận hàng', Boolean(koc.receiverName && koc.address)],
    ['Thanh toán', Boolean(koc.bankAccount && koc.idNumber)],
  ] as const;
  const missing = groups.filter(([, ok]) => !ok).map(([n]) => n);

  return (
    <>
      <Link href="/contacts" className="text-xs text-ink-3 hover:text-ink">← Danh bạ KOC</Link>

      <div className="mt-2 mb-5 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <Avatar src={koc.avatarUrl} name={koc.nickname ?? koc.name} size={56} />
          <div>
            <h1 className="text-xl font-semibold">{koc.nickname ?? koc.name}</h1>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-3">
              {koc.channelUrl ? <a href={koc.channelUrl} target="_blank" rel="noreferrer" className="link">@{koc.handle}</a> : <span>@{koc.handle}</span>}
              <span>{koc.platform}</span>
              {kl && <span className="pill bg-accent-soft text-accent">{kl}</span>}
              {koc.niche && <span className="pill bg-sunken text-ink-2">{koc.niche}</span>}
              {koc.pic?.name && <span>Phụ trách: {koc.pic.name}</span>}
              {nextFollow && (
                <span className={`pill ${nextFollow.followUpAt! <= today ? 'bg-critical-soft text-critical' : 'bg-sunken text-ink-2'}`}>Hẹn liên hệ {fmtDate(nextFollow.followUpAt)}</span>
              )}
              <span className={`pill ${missing.length ? 'bg-warning-soft text-warning' : 'bg-positive-soft text-positive'}`} title={missing.length ? `Thiếu: ${missing.join(', ')}` : undefined}>
                Đủ thông tin {groups.length - missing.length}/{groups.length}
              </span>
              {koc.category && <span className="pill bg-sunken text-ink-2">{koc.category}</span>}
              {rs?.byBrand.slice(0, 3).map((b) => (
                <Link key={b.brand} href={`/contacts?${coop ? '' : 'tab=new&'}review=${koc.id}`} className={`pill ${VERDICTS[b.latest.verdict]?.tone}`}>
                  {b.brand === ALL_BRANDS_SCOPE ? 'Mọi brand' : b.brand}: {VERDICTS[b.latest.verdict]?.label}
                </Link>
              ))}
              {rs && rs.byBrand.length > 3 && <span className="text-ink-3">+{rs.byBrand.length - 3} brand</span>}
              {sharedCount > 0 && <Link href={`/contacts?${coop ? '' : 'tab=new&'}owner=${koc.id}`} className="link">Cùng chủ / công ty quản lý (MCN) với {sharedCount} kênh</Link>}
            </div>
            <p className="mt-1 text-[13px] text-ink-2">Hồ sơ KOC: số TikTok, booking đã làm, liên hệ và giấy tờ thanh toán.</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {koc.platform === 'TikTok' && <Link href={`/creator/${koc.handle}`} className="btn">Xem hiệu quả bán hàng</Link>}
          {canEdit && <Link href={`/contacts?edit=${koc.id}`} className="btn">Sửa thông tin KOC</Link>}
        </div>
      </div>

      {(koc.blacklisted || koc.tags.length > 0) && (
        <div className={`mb-4 flex flex-wrap items-center gap-2 rounded-md px-3 py-2 text-[13px] ${koc.blacklisted ? 'bg-critical-soft text-critical' : 'bg-sunken'}`}>
          {koc.blacklisted && <b>Blacklist: {koc.blacklistReason ?? 'không ghi lý do'}.</b>}
          {koc.tags.map((t) => <Link key={t} href={`/contacts?tag=${encodeURIComponent(t)}`} className="pill bg-surface text-ink-2">{t}</Link>)}
        </div>
      )}

      {merge && (
        <div role="status" className={`mb-4 rounded-md px-3 py-2.5 ${merge === 'ok' ? 'bg-positive-soft text-positive' : 'bg-critical-soft text-critical'}`}>
          {merge === 'ok' ? 'Đã gộp KOC trùng vào hồ sơ này: listing, job, ghi chú, booking đã chuyển về đây.' : merge}
        </div>
      )}

      {(twins.length > 0 || koc.aliases.length > 0) && (
        <div className="mb-4 rounded-md bg-sunken px-3 py-2.5 text-[13px]">
          {koc.aliases.length > 0 && <p className="text-ink-2">ID kênh khác đã gộp vào hồ sơ này: {koc.aliases.map((a) => `@${a.handle}`).join(', ')}</p>}
          {twins.length > 0 && (
            <>
              <p className="font-medium">Có thể là cùng một KOC (ID kênh gần giống):</p>
              <ul className="mt-1 grid gap-1">
                {twins.map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center gap-2">
                    <Link href={`/contacts/${t.id}`} className="link">@{t.handle}</Link>
                    <span className="text-xs text-ink-3">{t.name} · {t.kl ?? t.klAuto ?? 'chưa có KL'} · {t.bookingCount} booking</span>
                    {canEdit && (
                      <form action={mergeKoc}>
                        <input type="hidden" name="id" value={t.id} />
                        <input type="hidden" name="target" value={koc.handle} />
                        <button className="link text-xs">Gộp @{t.handle} vào hồ sơ này</button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}


      <Section title="Hiệu quả 30 ngày trên TikTok" meta={koc.statsAt ? `Số ngày ${fmtDate(koc.statsAt)}, cập nhật 9:30 mỗi sáng` : 'Chưa có số TikTok của kênh này'}>
        <div className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
          <Stat label="Follower" value={fmtShort(koc.followers)} />
          <Stat label="View trung bình / video bán hàng" value={fmtNum(koc.avgViews)} />
          <Stat label="View trung bình / LIVE" value={fmtNum(koc.avgLiveViews)} />
          <Stat label="Số món bán" value={fmtNum(koc.unitsSold)} />
          <Stat label="GMV" value={p.gmvExactVnd != null ? fmtShort(p.gmvExactVnd) + ' ₫' : koc.gmvRange ?? '—'} sub={p.gmvExactVnd != null ? koc.gmvRange ?? undefined : undefined} />
          <Stat label="GMV / 1.000 view" value={koc.gpmUsd == null ? '—' : fmtVnd(koc.gpmUsd * USD_VND)} sub={koc.gpmUsd == null ? undefined : `${koc.gpmUsd} USD`} />
          <Stat label="Giá trị 1 đơn" value={p.aovText ?? (p.aovMid != null ? fmtVnd(p.aovMid) : '—')} />
          <Stat label="Tỷ lệ tương tác video" value={fmtPct(p.engagement, 2)} />
        </div>
        {history.length > 0 && (
          <details className="mt-4 border-t border-line pt-3" open={history.length > 1}>
            <summary className="cursor-pointer text-[13px] font-medium">Số các lần trước ({history.length} lần)</summary>
            <table className="tbl mt-2">
              <thead><tr><th>Ngày</th><th className="text-right">Follower</th><th className="text-right">View trung bình / video</th><th className="text-right">View trung bình / LIVE</th><th className="text-right">Số món bán</th><th>GMV</th></tr></thead>
              <tbody>
                {history.map((h, i) => {
                  const prev = history[i + 1];
                  return (
                    <tr key={h.id}>
                      <td>{fmtDate(h.at)}</td>
                      <td className="text-right">{fmtNum(h.followers)}<Delta now={h.followers} before={prev?.followers} /></td>
                      <td className="text-right">{fmtNum(h.avgViews)}<Delta now={h.avgViews} before={prev?.avgViews} /></td>
                      <td className="text-right">{fmtNum(h.avgLiveViews)}<Delta now={h.avgLiveViews} before={prev?.avgLiveViews} /></td>
                      <td className="text-right">{fmtNum(h.unitsSold)}<Delta now={h.unitsSold} before={prev?.unitsSold} /></td>
                      <td>{gmvLabel(h.gmvRange) ?? '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </details>
        )}
      </Section>

      {sources.length > 0 && (
        <Section title="Hiệu quả bán cho shop UpBase" meta={`Số TikTok, cập nhật ${fmtDate(sources[0].at)}`}>
          <table className="tbl">
            <tbody>
              {sources.map(({ s, m, shops }) => (
                <tr key={s.key} className="align-top">
                  <td className="whitespace-nowrap">
                    <Link href={`/data?src=${s.key}&ours=1`} className="link">{s.name}</Link>
                  </td>
                  <td className="text-[13px]">
                    {s.metrics.map((x, i) => (
                      <span key={x.label} className="mr-4 inline-block whitespace-nowrap">
                        <span className="text-ink-3">{x.label}</span> <span className="font-medium tabular-nums">{x.money ? `${fmtShort(m[i])} ₫` : fmtNum(m[i])}</span>
                      </span>
                    ))}
                    {s.shop && shops.length > 0 && (
                      <ul className="mt-1.5 space-y-0.5 border-l-2 border-line pl-2 text-xs">
                        {shops.slice(0, 5).map((x) => (
                          <li key={x.key} className="flex flex-wrap gap-x-3">
                            <span className="max-w-72 truncate font-medium" title={x.shop}>{x.shop}</span>
                            {s.metrics.map((mm, i) => (
                              <span key={mm.label} className="text-ink-3">{mm.label} <span className="tabular-nums text-ink-2">{mm.money ? `${fmtShort(x.m[i])} ₫` : fmtNum(x.m[i])}</span></span>
                            ))}
                          </li>
                        ))}
                        {shops.length > 5 && <li className="text-ink-3">+{shops.length - 5} {s.shop.label.toLowerCase()} khác</li>}
                      </ul>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="GMV đến từ đâu">
          <Bar label="Video" value={p.gmvVideo} />
          <Bar label="LIVE" value={p.gmvLive} />
          <Bar label="Thẻ sản phẩm" value={p.gmvShowcase} />
          <div className="mt-3 border-t border-line pt-3">
            {p.categories.length ? p.categories.map((c) => <Bar key={c.name} label={c.name} value={c.share} />) : <Empty />}
          </div>
        </Section>
        <Section title="Chân dung follower">
          <Bar label="Nữ" value={p.female} />
          <Bar label="Nam" value={p.male} />
          <Bar label="18–24 tuổi" value={p.age18_24} />
          <Bar label="25–34 tuổi" value={p.age25_34} />
          <div className="mt-3 border-t border-line pt-3">
            {p.locations.length ? p.locations.map((l) => <Bar key={l.name} label={l.name} value={l.share} />) : <Empty />}
          </div>
        </Section>
      </div>

      {(() => {
        // Số liệu đồng bộ từ Lark (3.4 KOCs tổng hợp) và Booker tự nhập ở Creator matching: dùng khi DWH thiếu, mọi đợt dùng lại.
        const km = (koc.metrics ?? {}) as KocMetrics;
        const rows = METRIC_INPUTS.flatMap((x) => (['booker', 'lark'] as const).flatMap((src) => {
          const e = km[src]?.[x.key];
          return e ? [{ x, src, e }] : [];
        }));
        if (!rows.length) return null;
        const show = (v: number | string, unit: string) => (typeof v === 'string' ? v : unit === '%' ? fmtPct(v) : unit === '₫' ? fmtVnd(v) : fmtNum(v));
        return (
          <Section title="Số liệu bổ sung" meta={`Dùng khi DWH thiếu số; Booker nhập ở bước Chấm điểm của Creator matching, quá ${STALE_DAYS} ngày nên cập nhật`}>
            <dl className="grid gap-x-6 gap-y-2 text-[13px] sm:grid-cols-3">
              {rows.map(({ x, src, e }) => {
                const old = src === 'booker' && Date.now() - +new Date(e.at) > STALE_DAYS * 86_400_000;
                return (
                  <div key={`${src}-${x.key}`}>
                    <dt className="text-xs text-ink-3">{x.label}</dt>
                    <dd className="tabular-nums">{show(e.v, x.unit)} <span className={`text-2xs ${old ? 'text-warning' : 'text-ink-3'}`}>{src === 'booker' ? `Booker${e.by ? ` ${e.by}` : ''} nhập` : 'Lark'} · {fmtDate(new Date(e.at))}{old ? ' · nên cập nhật' : ''}</span></dd>
                  </div>
                );
              })}
            </dl>
          </Section>
        );
      })()}

      <Section
        title="Hợp tác với UpBase"
        meta={`${collab.count} booking · tổng ${fmtVnd(collab.totalCost)}${collab.brands.length ? ` · ${collab.brands.length} brand` : ''}`}
      >
        {bookings.length ? (
          <>
            <div className="mb-3 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
              <Stat label="Giá booking gần nhất" value={fmtVnd(collab.lastPrice)} sub={collab.lastPriceNote ?? undefined} />
              <Stat label="Brand đã làm" value={String(collab.brands.length)} sub={collab.brands.slice(0, 3).join(', ')} />
              <Stat label="Booking có GMV cao nhất (30 ngày)" value={collab.best ? fmtVnd(collab.best.gmv30) : '—'} sub={collab.best ? `${collab.best.code} · ${collab.best.brand ?? ''}` : undefined} />
              <Stat label="Số brand đã hợp tác trên TikTok" value={fmtNum(p.brandCount)} />
            </div>
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead><tr><th>Mã BO</th><th>Brand</th><th>Hình thức</th><th>Ngày air</th><th className="text-right">Chi phí</th><th className="text-right">View / GMV 30 ngày</th><th className="text-right">ROI</th><th>Pipeline</th></tr></thead>
                <tbody>
                  {bookings.slice(0, 30).map((b) => (
                    <tr key={b.code}>
                      <td className="font-mono text-xs">{b.code}</td>
                      <td>{b.brand ?? '—'}<div className="max-w-56 truncate text-xs text-ink-3">{b.extra?.product}</div></td>
                      <td className="text-xs">{b.extra?.format ?? '—'}</td>
                      <td className="whitespace-nowrap">{b.linkAir?.startsWith('http') ? <a href={b.linkAir} target="_blank" rel="noreferrer" className="link">{fmtDate(b.airDate)}</a> : fmtDate(b.airDate)}</td>
                      <td className="text-right">{fmtNum(b.cost)}</td>
                      {(() => {
                        const r = airResult(b), roi = roiOf(r.gmv, b.cost);
                        return <>
                          <td className="text-right text-xs">{fmtShort(r.views)} · {fmtShort(r.gmv)}{r.views != null || r.gmv != null ? <div className="text-2xs text-ink-3">{r.src}</div> : null}</td>
                          <td className="text-right text-xs tabular-nums">{roi == null ? '—' : `${roi.toFixed(2).replace('.', ',')} lần`}</td>
                        </>;
                      })()}
                      <td>{b.pipeline ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {bookings.length > 30 && <p className="mt-2 text-xs text-ink-3">Hiện 30/{bookings.length} booking gần nhất. Xem đủ ở tab Booking.</p>}
            </div>
          </>
        ) : <Empty text="Chưa có booking nào với UpBase." />}
      </Section>

      <Section
        title="Job"
        meta={jobs.length ? `${jobs.length} job · nghiệm thu đạt ngay lần đầu ${firstPass}/${reviewed.length}${reviewed.length ? ` (${fmtPct(firstPass / reviewed.length, 0)})` : ''}` : undefined}
      >
        {jobs.length ? (
          <table className="tbl">
            <thead><tr><th>Job</th><th>Brand</th><th>Chặng</th><th>Hạn</th><th className="text-right">Giá</th><th>Nghiệm thu</th></tr></thead>
            <tbody>
              {jobs.map((j) => (
                <tr key={j.id}>
                  <td><Link href={`/jobs/${j.id}`} className="font-mono text-xs text-accent hover:underline">{jobCode(j.number)}</Link></td>
                  <td>{j.brand?.name ?? '—'}</td>
                  <td>{j.stage}</td>
                  <td>{fmtDate(j.deadline)}</td>
                  <td className="text-right">{fmtNum(j.price)}</td>
                  <td>{j.reviewResult ?? '—'}{firstReview.get(j.id) && firstReview.get(j.id) !== j.reviewResult && <span className="text-xs text-ink-3"> (lần đầu: {firstReview.get(j.id)})</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Empty text="Chưa có job. Job tự tạo khi brand chọn KOC này ở Listing." />}
      </Section>

      <Section title="Lịch sử Creator matching" meta={matches.length ? `${matches.length} đợt` : undefined}>
        {matches.length ? (
          <table className="tbl">
            <thead><tr><th>Đợt</th><th>Brand</th><th>Trạng thái</th><th>Điểm · kết luận</th><th>Lý do loại</th><th>Cập nhật</th></tr></thead>
            <tbody>
              {matches.map((m) => (
                <tr key={m.id}>
                  <td><Link href={`/matching/${m.brief.id}?c=${m.id}`} className="link">{m.brief.name}</Link></td>
                  <td>{m.brief.brand ?? '—'}</td>
                  <td>{STAGES[m.stage as Stage] ?? m.stage}</td>
                  <td className="text-xs">{m.total != null ? `${m.total.toFixed(1)} · ` : ''}{m.tier ?? '—'}</td>
                  <td className="text-xs">{m.rejectCode ? `${koLabel(m.rejectCode)}: ${m.reason ?? ''}` : m.stage === 'KO' ? (m.knockouts as { code: string }[]).map((k) => koLabel(k.code)).join(', ') : '—'}</td>
                  <td>{fmtDate(m.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Empty text="KOC chưa nằm trong đợt Creator matching nào." />}
      </Section>

      <Section title="Nhật ký liên hệ" meta="Ghi trao đổi, giá KOC báo, ngày hẹn liên hệ lại">
        <form action={addNote} className="mb-4 grid gap-2 sm:grid-cols-[1fr_auto_auto] sm:items-end">
          <input type="hidden" name="kocId" value={koc.id} />
          <div>
            <label htmlFor="note-body" className="label">Nội dung</label>
            <textarea id="note-body" name="body" required rows={2} className="input" placeholder="VD: Đã gửi brief, KOC báo giá 3tr/video, chờ brand duyệt" />
          </div>
          <div>
            <label htmlFor="note-follow" className="label">Hẹn liên hệ lại</label>
            <input id="note-follow" name="followUpAt" type="date" className="input" />
          </div>
          <button className="btn btn-primary">Lưu ghi chú</button>
        </form>
        {notes.length ? (
          <ol className="space-y-3">
            {notes.map((n) => (
              <li key={n.id} className="flex gap-3">
                <Avatar src={n.author?.avatarUrl} name={n.author?.name} size={28} />
                <div className="min-w-0 flex-1">
                  <div className="text-xs text-ink-3">
                    {n.author?.name ?? 'Người dùng đã xoá'}{n.channel && ` · ${n.channel}`} · {n.createdAt.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })}
                  </div>
                  <p className="text-[13px] whitespace-pre-line">{n.body}</p>
                  {n.followUpAt && (
                    <div className="mt-1 flex items-center gap-2 text-xs">
                      {n.doneAt ? (
                        <span className="text-ink-3 line-through">Hẹn {fmtDate(n.followUpAt)}</span>
                      ) : (
                        <>
                          <span className={`pill ${n.followUpAt <= today ? 'bg-critical-soft text-critical' : 'bg-warning-soft text-warning'}`}>Hẹn {fmtDate(n.followUpAt)}</span>
                          <form action={closeFollowUp}>
                            <input type="hidden" name="id" value={n.id} />
                            <button className="link">Đánh dấu xong</button>
                          </form>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ol>
        ) : <Empty text="Chưa có ghi chú nào." />}
      </Section>

      <Section title="Liên hệ & nhận hàng">
        <Info rows={[['SĐT', koc.phone], ['Zalo', koc.zalo], ['Email', koc.email], ['Người nhận hàng', koc.receiverName], ['SĐT nhận hàng', koc.receiverPhone], ['Địa chỉ', koc.address]]} />
      </Section>
      <LegalSection koc={koc} profiles={profiles} reveal={reveal === '1'} canSee={canSee} canEdit={canEdit && canSee} base={`/contacts/${koc.id}`} />
      {canEdit && canSee && lp && (lp === 'new' || lpProfile) && (
        <LegalDialog koc={koc} profile={lpProfile} type={type} nextNo={nextNo} banks={bankRows.map((b) => b.bankName!)} base={`/contacts/${koc.id}`} />
      )}
      {canEdit && (
        <form action={mergeKoc} className="mb-4 flex flex-wrap items-center gap-2 text-[13px] text-ink-3">
          <input type="hidden" name="id" value={koc.id} />
          <span>Hồ sơ này trùng với KOC khác? Gộp vào KOC có ID kênh</span>
          <input name="target" required placeholder="vd chengtom02" aria-label="ID kênh của KOC giữ lại" className="input h-8 w-48 text-[13px]" />
          <button className="btn h-8">Gộp KOC</button>
          <span className="text-xs">Listing, job, ghi chú, booking chuyển sang KOC đó; hồ sơ này bị xoá.</span>
        </form>
      )}
    </>
  );
}

function Section({ title, meta, children }: { title: string; meta?: string; children: React.ReactNode }) {
  return (
    <section className="mb-4 rounded-lg border border-line bg-surface px-5 py-4">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold">{title}</h2>
        {meta && <span className="text-xs text-ink-3">{meta}</span>}
      </div>
      {children}
    </section>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-ink-3">{label}</div>
      <div className="mt-0.5 truncate text-lg font-semibold tabular-nums">{value}</div>
      {sub && <div className="truncate text-xs text-ink-3">{sub}</div>}
    </div>
  );
}

function Bar({ label, value }: { label: string; value: number | null }) {
  return (
    <div className="mb-2 grid grid-cols-[9rem_1fr_3.5rem] items-center gap-3 text-[13px]">
      <span className="truncate text-ink-2">{label}</span>
      <span className="h-2 rounded-full bg-sunken"><span className="block h-2 rounded-full bg-accent" style={{ width: `${Math.min(100, (value ?? 0) * 100)}%` }} /></span>
      <span className="text-right tabular-nums">{fmtPct(value)}</span>
    </div>
  );
}

function Info({ rows }: { rows: [string, string | null][] }) {
  return (
    <dl className="grid grid-cols-[9rem_1fr] gap-x-3 gap-y-2 text-[13px]">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-ink-3">{k}</dt>
          <dd className={v ? '' : 'text-ink-3'}>{v || '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

const Empty = ({ text = 'Chưa có số liệu.' }: { text?: string }) => <p className="text-[13px] text-ink-3">{text}</p>;

function Delta({ now, before }: { now: number | null; before?: number | null }) {
  if (now == null || before == null || now === before) return null;
  const up = now > before;
  return <span className={`ml-1 text-xs ${up ? 'text-positive' : 'text-critical'}`}>{up ? '▲' : '▼'}{fmtShort(Math.abs(now - before))}</span>;
}
