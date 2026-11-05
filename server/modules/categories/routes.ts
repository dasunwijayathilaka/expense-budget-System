import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../db/pool';
import { conflict, notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { requireAuth, requireRole } from '../../middleware/auth';

const uuid = z.string().uuid('Invalid id');

const categorySchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500).default(''),
  active: z.boolean().default(true)
});

export const categoriesRouter = Router();

/** Every authenticated role can read categories (forms + reports). */
categoriesRouter.get('/categories', requireAuth, async (req, res) => {
  const isAdmin = req.user!.role === 'admin';
  const result = await query(
    `SELECT c.id, c.name, c.description, c.active, c.created_at,
            (SELECT count(*)::int FROM expenses e WHERE e.category_id = c.id) AS expense_count
       FROM expense_categories c
      ${isAdmin ? '' : 'WHERE c.active = true'}
      ORDER BY lower(c.name)`
  );
  res.json({ data: result.rows });
});

categoriesRouter.post('/categories', requireRole('admin'), validate({ body: categorySchema }), async (req, res) => {
  const body = req.body as z.infer<typeof categorySchema>;
  try {
    const result = await query(
      `INSERT INTO expense_categories (name, description, active, created_by) VALUES ($1, $2, $3, $4) RETURNING *`,
      [body.name, body.description, body.active, req.user!.id]
    );
    res.status(201).json({ data: result.rows[0] });
  } catch (error) {
    if ((error as { code?: string }).code === '23505') throw conflict('A category with that name already exists');
    throw error;
  }
});

categoriesRouter.patch(
  '/categories/:id',
  requireRole('admin'),
  validate({
    params: z.object({ id: uuid }),
    body: categorySchema.partial().refine((v) => Object.keys(v).length > 0, { message: 'No fields to update' })
  }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const body = req.body as Partial<z.infer<typeof categorySchema>>;
    const map: Record<string, string> = { name: 'name', description: 'description', active: 'active' };
    const set: string[] = [];
    const params: unknown[] = [];
    for (const [key, column] of Object.entries(map)) {
      const value = (body as Record<string, unknown>)[key];
      if (value !== undefined) {
        params.push(value);
        set.push(`${column} = $${params.length}`);
      }
    }
    if (set.length === 0) {
      res.status(400).json({ error: { message: 'No fields to update', code: 'bad_request' } });
      return;
    }
    params.push(id);
    try {
      const result = await query(
        `UPDATE expense_categories SET ${set.join(', ')}, updated_at = now() WHERE id = $${params.length} RETURNING *`,
        params
      );
      if (result.rows.length === 0) throw notFound('Category not found');
      res.json({ data: result.rows[0] });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') throw conflict('A category with that name already exists');
      throw error;
    }
  }
);

/**
 * Categories with expenses are deactivated instead of deleted so historical
 * spending keeps its category label.
 */
categoriesRouter.delete('/categories/:id', requireRole('admin'), validate({ params: z.object({ id: uuid }) }), async (req, res) => {
  const { id } = req.params as { id: string };
  const used = await query<{ count: number }>('SELECT count(*)::int AS count FROM expenses WHERE category_id = $1', [id]);
  if (used.rows[0].count > 0) {
    const result = await query('UPDATE expense_categories SET active = false, updated_at = now() WHERE id = $1 RETURNING id', [id]);
    if (result.rows.length === 0) throw notFound('Category not found');
    res.json({ data: { id, deleted: false, deactivated: true, expenseCount: used.rows[0].count } });
    return;
  }
  const result = await query('DELETE FROM expense_categories WHERE id = $1 RETURNING id', [id]);
  if (result.rows.length === 0) throw notFound('Category not found');
  res.json({ data: { id, deleted: true } });
});
