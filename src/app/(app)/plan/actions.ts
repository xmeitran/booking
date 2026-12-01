'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { audit } from '@/lib/booking/catalog';
import { runOnce } from '@/lib/cronJob';
import { db } from '@/lib/db';
import { optInt, str } from '@/lib/form';
import { fromLark, syncPlansJob } from '@/lib/lark/planSync';
import { planSlots } from '@/lib/matching/data';
import { guard } from '@/lib/auth/scope';
import { requirePerm, requireUser } from '@/lib/auth/session';
import { KL_LEVELS } from '../contacts/platforms';

// Đồng bộ plan từ Lark Base ngay (chạy nền sau khi trả trang); cùng khoá với cron nên không chạy chồng.
export async function syncPlansNow() {
  await requireUser();
  after(() => runOnce('plans', 2, syncPlansJob));
  revalidatePath('/plan');
}

export async function savePlan(_: string | null, fd: FormData): Promise<string | null> {
  const me = await requirePerm('plan.edit');
  const id = str(fd, 'id');
  const name = str(fd, 'name');
  const month = str(fd, 'month');
  const budget = optInt(fd, 'budget');
  if (fromLark(id)) return 'Plan này lấy từ Lark, hãy sửa trên Lark.';
  if (!name) return 'Nhập tên plan.';
  if (!/^\d{4}-\d{2}$/.test(month)) return 'Chọn tháng.';
  if (Number.isNaN(budget)) return 'Ngân sách phải là số nguyên từ 0 trở lên.';
  const data = { name, month, budget, note: str(fd, 'note') || null };
  const p = id ? await db.plan.update({ where: { id }, data }) : await db.plan.create({ data: { ...data, createdById: me.id } });
  await audit(me.id, 'Plan', p.id, id ? 'Sửa' : 'Tạo', data);
  revalidatePath('/plan');
  redirect(`/plan/${p.id}`);
}

export async function deletePlan(fd: FormData) {
  const me = await requirePerm('plan.edit');
  const id = str(fd, 'id');
  if (fromLark(id)) return; // đồng bộ lại sẽ tạo lại, xoá chỉ làm job mất liên kết
  await db.plan.delete({ where: { id } });
  await audit(me.id, 'Plan', id, 'Xoá');
  revalidatePath('/plan');
  redirect('/plan');
}

export async function saveLine(_: string | null, fd: FormData): Promise<string | null> {
  const me = await requirePerm('plan.edit');
  const id = str(fd, 'id');
  const planId = str(fd, 'planId');
  const brandId = str(fd, 'brandId') || null;
  const week = optInt(fd, 'week');
  const quantity = optInt(fd, 'quantity');
  const budget = optInt(fd, 'budget');
  const tier = str(fd, 'tier');
  if (fromLark(id)) return 'Dòng này lấy từ Lark, hãy sửa trên Lark.';
  if (!brandId) return 'Chọn brand.';
  if (Number.isNaN(week) || (week != null && (week < 1 || week > 5))) return 'Tuần phải từ 1 tới 5.';
  if (quantity == null || Number.isNaN(quantity)) return 'Nhập số KOC cần book (0 nếu dòng chỉ giữ ngân sách).';
  if (Number.isNaN(budget)) return 'Ngân sách phải là số nguyên từ 0 trở lên.';
  if (!quantity && !budget) return 'Nhập số KOC hoặc ngân sách cho dòng.';
  const productId = str(fd, 'productId') || null;
  if (productId && !(await db.product.count({ where: { id: productId, brandId } }))) return 'Sản phẩm không thuộc brand đã chọn, hãy chọn lại.';
  // PIC trống: lấy Booking PIC của brand (Danh mục → brand → Nhân sự phụ trách).
  const picId = str(fd, 'picId') || (await db.brandMember.findFirst({ where: { brandId, role: 'Booking PIC' } }))?.userId || null;
  const data = {
    planId, brandId, week, quantity, budget, picId,
    productId,
    tier: KL_LEVELS.includes(tier) ? tier : null,
    contentType: str(fd, 'contentType') || 'Video',
    note: str(fd, 'note') || null,
  };
  const line = id ? await db.planLine.update({ where: { id }, data }) : await db.planLine.create({ data });
  await audit(me.id, 'PlanLine', line.id, id ? 'Sửa' : 'Tạo', { planId, brandId, quantity, budget });
  revalidatePath(`/plan/${planId}`);
  redirect(`/plan/${planId}`);
}

export async function removeLine(fd: FormData) {
  const me = await requirePerm('plan.edit');
  if (fromLark(str(fd, 'id'))) return;
  const line = await db.planLine.delete({ where: { id: str(fd, 'id') } });
  await audit(me.id, 'PlanLine', line.id, 'Xoá');
  revalidatePath(`/plan/${line.planId}`);
  redirect(`/plan/${line.planId}`);
}

/** Tạo đợt Creator matching từ dòng plan: brand, SKU, tháng / tuần air, số KOC theo tier, ngân sách, format lấy từ dòng. Đã có thì mở đợt đó. */
export async function matchFromLine(fd: FormData) {
  const me = await requireUser();
  await guard(me, 'line', str(fd, 'id'));
  const line = await db.planLine.findUniqueOrThrow({ where: { id: str(fd, 'id') }, include: { plan: true, brand: true, product: true, briefs: { take: 1 } } });
  if (line.briefs[0]) redirect(`/matching/${line.briefs[0].id}`);
  const name = [line.brand?.name, line.product?.name, line.plan.name, line.week ? `Tuần ${line.week}` : null, line.tier, line.contentType].filter(Boolean).join(' · ');
  const brief = await db.matchBrief.create({
    data: {
      name, brand: line.brand?.name ?? null, brandId: line.brandId, category: line.brand?.category ?? null, productId: line.productId, planLineId: line.id, createdById: me.id,
      airMonth: line.plan.month, airWeek: line.week, budget: line.budget, format: line.contentType,
      // Số KOC theo cấp: cột KL1–KL7 của cùng dòng Lark; dòng plan có cấp riêng thì lấy dòng đó.
      slots: await planSlots(line.id),
      note: line.note,
    },
  });
  await audit(me.id, 'MatchBrief', brief.id, 'Tạo từ plan', { planLineId: line.id });
  redirect(`/matching/${brief.id}?step=1`);
}
