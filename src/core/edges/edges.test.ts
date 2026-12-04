import assert from 'node:assert/strict';
import test from 'node:test';
import { EdgeContext } from './edge_context.js';
import { EdgeRegistry, default_edge_registry } from './edge_registry.js';
import { insert_edge, validate_edge } from './edge_runtime.js';
import type { HydroEdge } from '../types/hydro_edge.js';
import type { HydroNode } from '../types/hydro_node.js';

const node = (id: string, content_hash = `h-${id}`): HydroNode => ({
    id,
    content_hash,
    content: { raw: 'x', canonical: 'x', summary: '' },
    facets: { emotional: null },
    world: { world_id: 'w', parent_world_id: null, zone: 'endocortex', scope_path: [] },
    temporal: { valid_from: 0, valid_to: null, observed_at: 0, recorded_at: 0, superseded_at: null },
    contract: {
        use_for_reasoning: true, requires_grounding: false, expires_if_unconfirmed: false,
        max_valid_duration: null, source_required: false, use_for_associative_recall: true,
        privacy_level: 'public', source_permission: null,
    },
    grounding: { worlddb_ref: null, source_ids: [], grounding_score: 0.5 },
    state: { status: 'active', confidence: 0.9 },
    vectors: { semantic: null, type_vector: null, world_vector: null },
    provenance: { created_by: 'u1', source_trace: [] },
    metadata: {},
}) as unknown as HydroNode;

const edge = (overrides: Record<string, unknown> = {}): HydroEdge => ({
    id: 'e1',
    from: 'a',
    to: 'b',
    type: 'refers_to',
    confidence: 0.9,
    weight: 1,
    temporal: {},
    handler: {},
    provenance: {},
    ...overrides,
}) as unknown as HydroEdge;

test('EdgeContext stores nodes, tracks dirty ids, and updates sub-objects immutably', () => {
    const ctx = new EdgeContext({ now: 100 });
    ctx.add_node(node('n1'));
    assert.equal(ctx.get_node('n1').id, 'n1');
    assert.equal(ctx.has_node('n2'), false);
    assert.throws(() => ctx.get_node('n2'), /node not found/);
    assert.deepEqual(ctx.changed_node_list().map((n) => n.id), ['n1']);

    const updated = ctx.update_node_state('n1', { confidence: 0.4 });
    assert.equal(updated.state.confidence, 0.4);
    assert.equal(ctx.get_node('n1').state.confidence, 0.4);
    ctx.update_node_temporal('n1', { valid_to: 50 });
    assert.equal(ctx.get_node('n1').temporal.valid_to, 50);
    ctx.update_node_grounding('n1', { grounding_score: 0.8 });
    assert.equal(ctx.get_node('n1').grounding.grounding_score, 0.8);
    assert.equal(ctx.node_list().length, 1);
});

test('EdgeContext contradictions, pressure, and unresolved filtering', () => {
    const ctx = new EdgeContext({ now: 7 });
    const c = ctx.add_contradiction('a', 'b', 0.8);
    assert.equal(c.id, 'contradiction:a|b');
    assert.equal(c.severity, 0.8);
    assert.equal(c.created_at, 7);
    assert.equal(ctx.unresolved_contradictions().length, 1);
    assert.equal(ctx.pressure_of('x'), 0);
    assert.equal(ctx.bump_pressure('x', 0.5), 0.5);
    assert.equal(ctx.bump_pressure('x', 0.25), 0.75);
    const resolved = { ...c, resolved: true };
    void resolved;
});

test('EdgeContext entity resolver follows alias chains and survives cycles', () => {
    const ctx = new EdgeContext();
    ctx.set_alias('e1', 'e2');
    ctx.set_alias('e2', 'e3');
    assert.equal(ctx.resolve_entity('e1'), 'e3');
    assert.equal(ctx.resolve_entity('e3'), 'e3');
    ctx.set_alias('e3', 'e1');
    assert.equal(ctx.resolve_entity('e1'), 'e1');
});

test('EdgeContext containment, references, derivations, support, history, shifts', () => {
    const ctx = new EdgeContext({ now: 5 });
    ctx.add_node(node('p'));
    ctx.add_node(node('c1', 'h1'));
    ctx.add_node(node('c2', 'h2'));
    ctx.add_containment('p', 'c1');
    ctx.add_containment('p', 'c2');
    ctx.add_containment('p', 'c1');
    assert.deepEqual(ctx.children_of('p').sort(), ['c1', 'c2']);
    assert.equal(typeof ctx.world_merkle_root('p'), 'string');
    assert.equal(ctx.world_merkle_root('p').length > 0, true);

    ctx.add_reference('a', 'b');
    ctx.add_derivation('d', 's1');
    ctx.add_derivation('d', 's2');
    assert.deepEqual(ctx.sources_of('d').sort(), ['s1', 's2']);
    ctx.add_support('t', 'sup');
    assert.deepEqual(ctx.supports_of('t'), ['sup']);
    ctx.link_history('old', 'new');
    assert.equal(ctx.successor_of('old'), 'new');
    assert.equal(ctx.successor_of('none'), undefined);
    ctx.record_semantic_shift('old', 'new', 'meaning drifted');
    assert.deepEqual(ctx.shifts(), [{ from: 'old', to: 'new', at: 5, note: 'meaning drifted' }]);
});

test('EdgeContext provenance append and audit log', () => {
    const ctx = new EdgeContext({ now: 9 });
    ctx.add_node(node('n1'));
    const updated = ctx.append_provenance_source('n1', { source_id: 's1', ref: 'src:1', at: 1 });
    assert.equal(updated.provenance.source_trace.length, 1);
    const e = edge();
    const audit = ctx.write_audit(e, ['n1'], 'did a thing');
    assert.equal(audit.edge_id, 'e1');
    assert.equal(audit.at, 9);
    assert.deepEqual(ctx.audit_log(), [audit]);
});

test('EdgeContext snapshot/restore rolls back all state', () => {
    const ctx = new EdgeContext({ now: 1 });
    ctx.add_node(node('n1'));
    const snap = ctx.snapshot();
    ctx.add_node(node('n2'));
    ctx.update_node_state('n1', { confidence: 0.1 });
    ctx.add_contradiction('a', 'b', 1);
    ctx.set_alias('x', 'y');
    ctx.add_containment('p', 'c');
    ctx.bump_pressure('p', 2);
    ctx.write_audit(edge(), [], 'noise');
    ctx.restore(snap);
    assert.equal(ctx.has_node('n2'), false);
    assert.equal(ctx.get_node('n1').state.confidence, 0.9);
    assert.equal(ctx.unresolved_contradictions().length, 0);
    assert.equal(ctx.resolve_entity('x'), 'x');
    assert.deepEqual(ctx.children_of('p'), []);
    assert.equal(ctx.pressure_of('p'), 0);
    assert.equal(ctx.audit_log().length, 0);
});

test('EdgeRegistry registers handlers and default registry covers all edge types', () => {
    const registry = new EdgeRegistry();
    assert.equal(registry.has('x'), false);
    const handler = { type: 'x', run: () => ({ affected_node_ids: [], notes: [] }) };
    assert.equal(registry.register(handler), registry);
    assert.equal(registry.get('x'), handler);
    assert.deepEqual(registry.types(), ['x']);
    const defaults = default_edge_registry();
    for (const type of ['contains', 'refers_to', 'same_as', 'supports', 'contradicts', 'supersedes', 'derived_from', 'grounds', 'semantic_shift']) {
        assert.ok(defaults.has(type), `missing handler for ${type}`);
    }
});

test('validate_edge rejects malformed edges', () => {
    assert.throws(() => validate_edge(edge({ id: '' })), /missing an id/);
    assert.throws(() => validate_edge(edge({ from: '' })), /needs both from and to/);
    assert.throws(() => validate_edge(edge({ type: '' })), /missing a type/);
    assert.throws(() => validate_edge(edge({ confidence: 1.5 })), /confidence out of range/);
    assert.throws(() => validate_edge(edge({ confidence: -0.1 })), /confidence out of range/);
    assert.throws(() => validate_edge(edge({ weight: -1 })), /weight must be >= 0/);
    validate_edge(edge());
});

test('insert_edge runs the handler, writes audit, and lists known types on failure', () => {
    const ctx = new EdgeContext();
    ctx.add_node(node('a'));
    ctx.add_node(node('b'));
    const result = insert_edge(edge(), ctx);
    assert.equal(result.ok, true);
    assert.equal(result.audit.edge_type, 'refers_to');
    assert.equal(result.notes[0], 'a refers_to b');

    assert.throws(() => insert_edge(edge({ type: 'nope' }), ctx), /unknown edge type "nope"/);
    assert.throws(() => insert_edge(edge({ from: 'missing' }), ctx), /node not found/);
});

test('insert_edge rolls back context mutations when the handler throws', () => {
    const ctx = new EdgeContext();
    ctx.add_node(node('a'));
    ctx.add_node(node('b'));
    const registry = new EdgeRegistry().register({
        type: 'boom',
        run: (_e, c) => {
            c.add_node(node('ghost'));
            throw new Error('handler failed');
        },
    });
    assert.throws(() => insert_edge(edge({ type: 'boom' }), ctx, registry), /handler failed/);
    assert.equal(ctx.has_node('ghost'), false);
});
