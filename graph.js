import {$, uncertain} from './ui.js';

const NS = 'http://www.w3.org/2000/svg';
const W = 180, H = 68, X_STEP = 180, Y_STEP = 220;
const ZOOM_STEP = 1.085;
const clamp = (n, min, max) => Math.max(min, Math.min(n, max));

function draw(parent, tag, attrs, value) {
  const node = document.createElementNS(NS, tag);
  for (const [key, val] of Object.entries(attrs)) node.setAttribute(key, val);
  if (value !== undefined) node.textContent = value;
  parent.append(node);
  return node;
}

function generationsOf(people, relationships, unions) {
  const groupOf = new Map(people.map(p => [p.id, p.id]));
  const members = new Map(people.map(p => [p.id, [p.id]]));
  const childIds = new Map(people.map(p => [p.id, []]));
  for (const {parent, child} of relationships) childIds.get(parent).push(child);

  function descendsFrom(start, target) {
    const seen = new Set([start]);
    for (const group of seen) {
      for (const id of members.get(group)) {
        for (const child of childIds.get(id)) {
          const next = groupOf.get(child);
          if (next === target) return true;
          seen.add(next);
        }
      }
    }
    return false;
  }

  function align(a, b) {
    const first = groupOf.get(a), second = groupOf.get(b);
    if (first === second || descendsFrom(first, second) || descendsFrom(second, first)) return;
    for (const id of members.get(second)) {
      groupOf.set(id, first);
      members.get(first).push(id);
    }
    members.delete(second);
  }

  for (const {a, b} of unions) align(a, b);
  for (const children of childIds.values()) {
    for (const sibling of children.slice(1)) align(children[0], sibling);
  }

  const generation = new Map([...members.keys()].map(id => [id, -Infinity]));
  const parents = new Map([...members.keys()].map(id => [id, new Set()]));
  const remaining = new Map([...members.keys()].map(id => [id, 0]));
  for (const person of people) {
    const group = groupOf.get(person.id);
    generation.set(group, Math.max(generation.get(group), person.generation));
  }
  for (const {parent, child} of relationships) {
    const a = groupOf.get(parent), b = groupOf.get(child);
    if (parents.get(b).has(a)) continue;
    parents.get(b).add(a);
    remaining.set(a, remaining.get(a) + 1);
  }
  const ready = [...members.keys()].filter(id => !remaining.get(id));
  for (const child of ready) {
    for (const parent of parents.get(child)) {
      generation.set(parent, Math.max(generation.get(parent), generation.get(child) + 1));
      remaining.set(parent, remaining.get(parent) - 1);
      if (!remaining.get(parent)) ready.push(parent);
    }
  }
  return new Map(people.map(p => [p.id, generation.get(groupOf.get(p.id))]));
}

const branchLabels = [
  ['ino', 1.9, 4.03], ['kon', 4.35, 3.44],
  ['shi', 11, 4.45], ['orl', 15, 4.45],
  ['suh', 18, 4.45], ['kar', 21.1, 4.45],
];

function arrangeTree(archive) {
  const generation = generationsOf(archive.people, archive.relationships, archive.unions);
  const top = Math.max(...generation.values());
  const rows = new Map();
  const positions = new Map();
  const members = [...archive.people].sort((a, b) => (a.x ?? Infinity) - (b.x ?? Infinity));
  for (const person of members) {
    const level = generation.get(person.id);
    if (!rows.has(level)) rows.set(level, []);
    const row = rows.get(level);
    const branchOffset = ['shi', 'orl', 'suh', 'kar'].includes(person.branch) ? 5 : 0;
    const x = ((person.x ?? (row.at(-1) || 0) / X_STEP + 2) + branchOffset) * X_STEP;
    let chosen = x;
    while (row.some(occupied => Math.abs(occupied - chosen) < W + 36)) chosen += W + 44;
    row.push(chosen);
    positions.set(person.id, {x: chosen, y: (top - level) * Y_STEP});
  }
  return {positions, top};
}

class PriorityQueue {
  items = [];

  push(item) {
    let i = this.items.length;
    this.items.push(item);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.items[parent].priority <= item.priority) break;
      this.items[i] = this.items[parent];
      i = parent;
    }
    this.items[i] = item;
  }

  pop() {
    const first = this.items[0], last = this.items.pop();
    if (!this.items.length) return first;
    let i = 0;
    while (i * 2 + 1 < this.items.length) {
      let child = i * 2 + 1;
      if (child + 1 < this.items.length && this.items[child + 1].priority < this.items[child].priority) child++;
      if (last.priority <= this.items[child].priority) break;
      this.items[i] = this.items[child];
      i = child;
    }
    this.items[i] = last;
    return first;
  }
}

function orthogonalRouter(boxes, lines) {
  const unique = values => [...new Set(values)].sort((a, b) => a - b);
  const points = lines.flatMap(line => [line.from, line.to]);
  const xs = unique([...points.map(p => p.x), ...boxes.flatMap(b => [b.x - W / 2 - 14, b.x + W / 2 + 14])]);
  const ys = unique([...points.map(p => p.y), ...boxes.flatMap(b => [b.y - H / 2 - 14, b.y + H / 2 + 14])]);
  const width = xs.length;
  const size = width * ys.length;
  const xIndex = new Map(xs.map((x, i) => [x, i]));
  const yIndex = new Map(ys.map((y, i) => [y, i]));
  const index = p => yIndex.get(p.y) * width + xIndex.get(p.x);
  const occupied = new Map();
  const visited = new Map();
  const cache = new Map();
  const coordinate = n => ({x: xs[n % width], y: ys[Math.floor(n / width)]});

  function neighbors(node) {
    if (cache.has(node)) return cache.get(node);
    const col = node % width;
    const row = Math.floor(node / width);
    const a = coordinate(node);
    const adjacent = [];
    for (const [x, y, direction] of [[col - 1, row, 0], [col + 1, row, 0], [col, row - 1, 1], [col, row + 1, 1]]) {
      if (x < 0 || x >= width || y < 0 || y >= ys.length) continue;
      const b = {x: xs[x], y: ys[y]};
      const left = Math.min(a.x, b.x), right = Math.max(a.x, b.x);
      const top = Math.min(a.y, b.y), bottom = Math.max(a.y, b.y);
      if (boxes.some(box => right > box.x - W / 2 - 5 && left < box.x + W / 2 + 5
          && bottom > box.y - H / 2 - 5 && top < box.y + H / 2 + 5)) continue;
      const next = y * width + x;
      adjacent.push({next, direction, length: right - left + bottom - top,
        key: Math.min(node, next) * size + Math.max(node, next)});
    }
    cache.set(node, adjacent);
    return adjacent;
  }

  function route(line) {
    const start = index(line.from), end = index(line.to);
    if (start === end) return [line.from];
    const heap = new PriorityQueue(), costs = new Map(), previous = new Map();
    for (const direction of [0, 1]) {
      const state = start * 2 + direction;
      heap.push({state, cost: 0, priority: 0});
      costs.set(state, 0);
    }
    while (heap.items.length) {
      const {state, cost} = heap.pop();
      if (cost !== costs.get(state)) continue;
      const node = Math.floor(state / 2);
      if (node === end) {
        const result = [node];
        for (let step = state; previous.has(step);) {
          const {from, key, direction} = previous.get(step);
          occupied.set(key, line.group);
          visited.set(step, line.group);
          visited.set(Math.floor(from / 2) * 2 + direction, line.group);
          step = from;
          result.push(Math.floor(step / 2));
        }
        return result.reverse().map(coordinate).filter((p, i, all) =>
          i === 0 || i === all.length - 1 ||
          !((all[i - 1].x === p.x && p.x === all[i + 1].x) ||
            (all[i - 1].y === p.y && p.y === all[i + 1].y)));
      }
      for (const edge of neighbors(node)) {
        const next = edge.next * 2 + edge.direction;
        const oldWire = occupied.get(edge.key);
        const crossing = visited.get(edge.next * 2 + (1 - edge.direction));
        const nextCost = cost + edge.length + (edge.direction === state % 2 ? 0 : 24)
          + (oldWire !== undefined && oldWire !== line.group ? 800 : 0)
          + (crossing !== undefined && crossing !== line.group && edge.next !== end ? 380 : 0);
        if (nextCost >= (costs.get(next) ?? Infinity)) continue;
        const point = coordinate(edge.next);
        const estimate = Math.abs(point.x - line.to.x) + Math.abs(point.y - line.to.y);
        costs.set(next, nextCost);
        previous.set(next, {from: state, key: edge.key, direction: edge.direction});
        heap.push({state: next, cost: nextCost, priority: nextCost + estimate});
      }
    }
    return null;
  }
  return route;
}

function connections(edges, unions, positions) {
  const children = new Map(), groups = new Map();
  const couples = new Map();
  const keyOf = ids => [...ids].sort().join(',');
  const boxes = [...positions.values()];
  const routes = [], fallback = [], junctions = [];
  for (const edge of edges) {
    const key = edge.child + ':' + uncertain(edge);
    if (!children.has(key)) children.set(key, []);
    children.get(key).push(edge);
  }
  for (const list of children.values()) {
    const sources = list.map(edge => edge.parent).sort();
    const dashed = uncertain(list[0]);
    const key = keyOf(sources) + ':' + dashed;
    if (!groups.has(key)) groups.set(key, {key, sources, targets: [], dashed});
    groups.get(key).targets.push(list[0].child);
  }

  for (const union of unions) {
    const [left, right] = [positions.get(union.a), positions.get(union.b)].sort((a, b) => a.x - b.x);
    const ids = [union.a, union.b];
    const direct = left.y === right.y && !boxes.some(p => p.y === left.y && p.x > left.x && p.x < right.x);
    const dashed = uncertain(union);
    const family = groups.get(keyOf(ids) + ':' + dashed);
    const join = {x: (left.x + right.x) / 2, y: left.y};
    const line = {group: family?.key ?? 'union:' + keyOf(ids), members: [...ids, ...(family?.targets || [])],
      dashed, union: true};
    const from = {x: left.x + W / 2, y: left.y}, to = {x: right.x - W / 2, y: right.y};
    if (direct) {
      routes.push({...line, points: [from, to]});
      if (family) couples.set(family.key, join);
    } else {
      fallback.push({...line, from: {...from, x: from.x + 14}, to: {...to, x: to.x - 14}, startX: -14, endX: 14});
    }
  }

  const ports = new Map();
  for (const group of groups.values()) {
    for (const [side, ids] of [['bottom', couples.has(group.key) ? [] : group.sources], ['top', group.targets]]) {
      for (const id of ids) {
        const key = side + ':' + id;
        if (!ports.has(key)) ports.set(key, []);
        ports.get(key).push(group.key);
      }
    }
  }
  function port(id, side, key) {
    const p = positions.get(id);
    const keys = ports.get(side + ':' + id);
    const offset = (keys.indexOf(key) - (keys.length - 1) / 2) * Math.min(24, (W - 36) / keys.length);
    return {x: p.x + offset, y: p.y + (side === 'top' ? -H / 2 : H / 2)};
  }

  const byRow = new Map();
  for (const group of groups.values()) {
    const join = couples.get(group.key);
    const from = join ? [join] : group.sources.map(id => port(id, 'bottom', group.key));
    const to = group.targets.map(id => port(id, 'top', group.key));
    const line = {group: group.key, dashed: group.dashed, members: [...group.sources, ...group.targets]};
    const y = Math.max(...from.map(p => p.y)) + (join ? H / 2 : 0);
    if (from.some(p => p.y !== from[0].y) || to.some(p => p.y - y !== Y_STEP - H)) {
      for (const source of from) {
        for (const target of to) {
          const margin = join ? 0 : 14;
          fallback.push({...line, from: {...source, y: source.y + margin}, to: {...target, y: target.y - 14},
            startY: -margin, endY: 14});
        }
      }
      continue;
    }
    const left = Math.min(...[...from, ...to].map(p => p.x));
    const right = Math.max(...[...from, ...to].map(p => p.x));
    if (!byRow.has(y)) byRow.set(y, []);
    byRow.get(y).push({line, join, from, to, left, right});
  }

  for (const [y, families] of byRow) {
    const lanes = [];
    families.sort((a, b) => Number(a.line.dashed) - Number(b.line.dashed) || a.left - b.left);
    for (const family of families) {
      let lane = lanes.findIndex(occupied => occupied.every(other =>
        family.left > other.right + 9 || family.right < other.left - 9));
      if (lane < 0) lane = lanes.push([]) - 1;
      lanes[lane].push(family);
    }
    for (const [lane, familiesAtLevel] of lanes.entries()) {
      const rail = y + (Y_STEP - H) * (lane + 1) / (lanes.length + 1);
      for (const {line, join, from, to, left, right} of familiesAtLevel) {
        if (left !== right) routes.push({...line, points: [{x: left, y: rail}, {x: right, y: rail}]});
        for (const point of [...from, ...to]) routes.push({...line, points: [point, {x: point.x, y: rail}]});
        const taps = new Set([...from, ...to].map(point => point.x));
        for (const x of taps) {
          if (x > left && x < right) junctions.push({...line, x, y: rail});
        }
        if (join) junctions.push({...line, ...join, union: true});
      }
    }
  }
  return {routes, fallback, junctions};
}

function wireSegments(routes) {
  const horizontal = [], vertical = [];
  for (const route of routes) {
    route.segments = [];
    for (let i = 1; i < route.points.length; i++) {
      const from = route.points[i - 1], to = route.points[i];
      if (from.x === to.x && from.y === to.y) continue;
      const segment = {from, to, route, gaps: []};
      route.segments.push(segment);
      (from.y === to.y ? horizontal : vertical).push(segment);
    }
  }
  for (const a of horizontal) {
    const left = Math.min(a.from.x, a.to.x), right = Math.max(a.from.x, a.to.x);
    for (const b of vertical) {
      const top = Math.min(b.from.y, b.to.y), bottom = Math.max(b.from.y, b.to.y);
      if (a.route.group === b.route.group || b.from.x <= left || b.from.x >= right
          || a.from.y <= top || a.from.y >= bottom) continue;
      const distance = Math.abs(b.from.x - a.from.x);
      a.gaps.push([Math.max(0, distance - 4.5), Math.min(right - left, distance + 4.5)]);
    }
  }
}

function wirePath(segments) {
  let path = '';
  let pen;
  for (const {from, to, gaps} of segments) {
    if (pen !== from) path += ` M${from.x} ${from.y}`;
    const direction = Math.sign(to.x - from.x);
    let drawnTo = 0;
    for (const [start, end] of gaps.sort(([a], [b]) => a - b)) {
      if (start > drawnTo) path += ` L${from.x + direction * start} ${from.y}`;
      if (end > drawnTo) {
        path += ` M${from.x + direction * end} ${from.y}`;
        drawnTo = end;
      }
    }
    path += ` L${to.x} ${to.y}`;
    pen = to;
  }
  return path.trim();
}

function renderLines(world, positions, edges, unions) {
  const {routes, fallback, junctions} = connections(edges, unions, positions);
  const route = fallback.length ? orthogonalRouter([...positions.values()], fallback) : null;
  const layer = draw(world, 'g', {'aria-hidden': 'true', fill: 'none', 'stroke-linejoin': 'round', class: 'wires'});
  let failures = 0;
  for (const line of fallback) {
    const points = route(line);
    if (!points) {
      failures++;
      continue;
    }
    points.unshift({x: line.from.x + (line.startX || 0), y: line.from.y + (line.startY || 0)});
    points.push({x: line.to.x + (line.endX || 0), y: line.to.y + (line.endY || 0)});
    routes.push({...line, points});
  }
  wireSegments(routes);
  const wire = item => item.dashed ? 'var(--hypothesis-wire)' : item.union ? 'var(--union-wire)' : 'var(--wire)';
  const byPerson = new Map();
  function register(node, line) {
    node.classList.add('wire');
    for (const id of line.members) {
      if (!byPerson.has(id)) byPerson.set(id, []);
      byPerson.get(id).push(node);
    }
  }
  for (const line of routes) {
    const piece = draw(layer, 'path', {d: wirePath(line.segments), stroke: wire(line), class: 'wire-path',
      'vector-effect': 'non-scaling-stroke', 'data-connection': line.union ? 'union' : 'parent',
      'stroke-dasharray': line.dashed ? '4 4' : 'none', 'data-edge': line.group});
    register(piece, line);
  }
  for (const point of junctions) {
    const dot = draw(layer, 'circle', {cx: point.x, cy: point.y, r: point.union ? 4.1 : 2.8, fill: wire(point)});
    register(dot, point);
  }
  return {failures, layer, byPerson};
}

function nameLines(name) {
  const lines = [''];
  for (const word of name.split(/\s+/)) {
    const last = lines.length - 1;
    if (lines[last] && lines[last].length + word.length > 23) lines.push(word);
    else lines[last] += (lines[last] ? ' ' : '') + word;
  }
  return lines.slice(0, 3).map((line, i) => line.length > 26 || (i === 2 && lines.length > 3)
    ? line.slice(0, 25) + '…' : line);
}

export class FamilyGraph {
  constructor({choose}) {
    this.svg = $('graph');
    this.world = $('world');
    this.choose = choose;
    this.pointers = new Map();
    this.view = {x: 0, y: 0, w: 900, h: 600};
    this.box = {...this.view};
    this.svg.addEventListener('wheel', event => {
      event.preventDefault();
      const units = event.deltaMode;
      const pixels = event.deltaY * (units === 1 ? 16 : units === 2 ? this.svg.clientHeight : 1);
      if (!pixels) return;
      const p = this.point(event);
      this.zoom(Math.exp(clamp(pixels, -58, 58) * .00105), p.x, p.y);
    }, {passive: false});
    this.svg.addEventListener('pointerdown', event => this.pointerDown(event));
    this.svg.addEventListener('pointermove', event => this.pointerMove(event));
    this.svg.addEventListener('pointerup', event => this.pointerEnd(event));
    this.svg.addEventListener('pointercancel', event => this.pointerEnd(event, true));
    this.svg.addEventListener('keydown', event => this.key(event));
    new ResizeObserver(() => this.update()).observe(this.svg);
  }

  render(archive) {
    const {positions, top} = arrangeTree(archive);
    this.positions = positions;
    this.nodes = new Map();
    this.world.replaceChildren();
    const points = [...positions.values()];
    const x = Math.min(...points.map(p => p.x)) - W / 2 - 88;
    const y = Math.min(...points.map(p => p.y)) - H / 2 - 85;
    const right = Math.max(...points.map(p => p.x)) + W / 2 + 88;
    const bottom = Math.max(...points.map(p => p.y)) + H / 2 + 85;
    this.bounds = {x, y, w: right - x, h: bottom - y};
    this.wires = renderLines(this.world, positions, archive.relationships, archive.unions);
    this.world.dataset.unrouted = this.wires.failures;
    const labels = draw(this.world, 'g', {'aria-hidden': 'true', class: 'branch-labels'});
    for (const [id, column, level] of branchLabels) {
      if (!archive.branches[id]) continue;
      draw(labels, 'text', {'data-lineage': id, x: column * X_STEP, y: (top - level) * Y_STEP},
        archive.branches[id]);
    }
    if (positions.has('k_vas') && positions.has('k_evd')) {
      const a = positions.get('k_vas'), b = positions.get('k_evd');
      draw(labels, 'text', {'data-lineage': 'suh', x: (a.x + b.x) / 2, y: Math.min(a.y, b.y) - 61},
        'Казанские архивные версии');
    }
    if (positions.has('oleg') && positions.has('elena')) {
      const point = positions.get('oleg');
      draw(labels, 'text', {'data-lineage': 'suh', x: point.x + 170, y: point.y - 48}, 'Пермская ветвь');
    }
    const nodes = draw(this.world, 'g', {});
    for (const person of archive.people) this.drawPerson(nodes, person, positions.get(person.id));
  }

  drawPerson(frame, person, p) {
    const group = draw(frame, 'g', {class: 'person', transform: `translate(${p.x - W / 2} ${p.y - H / 2})`,
      tabindex: 0, role: 'button', 'aria-label': person.name + (uncertain(person) ? ', предположение' : ''),
      'aria-pressed': 'false', 'data-person': person.id, 'data-lineage': person.branch});
    this.nodes.set(person.id, group);
    draw(group, 'rect', {width: W, height: H, rx: 8, class: 'person-frame',
      'stroke-dasharray': uncertain(person) ? '4 3' : 'none'});
    const dates = [person.birth, person.death].filter(Boolean).join(' — ') || person.role;
    const names = nameLines(person.name);
    const baseline = (dates ? 32 : 39) - (names.length - 1) * 7;
    names.forEach((name, i) => draw(group, 'text', {x: W / 2, y: baseline + i * 14, class: 'person-name'}, name));
    if (dates) draw(group, 'text', {x: W / 2, y: 58, class: 'person-dates'},
      dates.length > 31 ? dates.slice(0, 30) + '…' : dates);
  }

  select(id) {
    this.nodes.get(this.selected)?.setAttribute('aria-pressed', 'false');
    this.wires.byPerson.get(this.selected)?.forEach(wire => wire.classList.remove('is-active'));
    this.selected = id;
    this.nodes.get(id)?.setAttribute('aria-pressed', 'true');
    this.wires.byPerson.get(id)?.forEach(wire => wire.classList.add('is-active'));
    this.wires.layer.classList.toggle('has-active', this.wires.byPerson.has(id));
  }

  focusNode(id) {
    this.nodes.get(id)?.focus({preventScroll: true});
  }

  update() {
    const {clientWidth, clientHeight} = this.svg;
    if (!clientWidth || !clientHeight) return;
    const ratio = clientWidth / clientHeight;
    const {x, y, w, h} = this.view;
    const width = Math.max(w, h * ratio), height = width / ratio;
    this.box = {x: x + (w - width) / 2, y: y + (h - height) / 2, w: width, h: height};
    this.svg.setAttribute('viewBox', Object.values(this.box).join(' '));
    this.svg.classList.toggle('overview', clientWidth / width < .27);
  }

  point(event) {
    const rect = this.svg.getBoundingClientRect();
    return {x: this.box.x + (event.clientX - rect.x) * this.box.w / rect.width,
      y: this.box.y + (event.clientY - rect.y) * this.box.h / rect.height};
  }

  fit() {
    if (!this.bounds) return;
    this.view = {...this.bounds};
    this.update();
  }

  reveal(id, panel) {
    const point = this.positions.get(id);
    const {clientWidth, clientHeight} = this.svg;
    const units = this.box.w / clientWidth;
    const padding = 24 * units;
    const edge = clientWidth <= 700 ? {right: 0, bottom: panel.offsetHeight * units}
      : {right: panel.offsetWidth * units, bottom: 0};
    const left = this.box.x + padding + W / 2, top = this.box.y + padding + H / 2;
    const right = Math.max(left, this.box.x + this.box.w - padding - W / 2 - edge.right);
    const bottom = Math.max(top, this.box.y + clientHeight * units - padding - H / 2 - edge.bottom);
    const dx = point.x - clamp(point.x, left, right);
    const dy = point.y - clamp(point.y, top, bottom);
    if (dx || dy) this.pan(dx, dy);
  }

  zoom(factor, x = this.box.x + this.box.w / 2, y = this.box.y + this.box.h / 2) {
    if (!this.bounds) return;
    const fitted = Math.max(this.bounds.w, this.bounds.h * this.box.w / this.box.h);
    const rate = clamp(this.box.w * factor, this.svg.clientWidth / 1.65, fitted * 1.42) / this.box.w;
    this.moveCamera(x - (x - this.box.x) * rate, y - (y - this.box.y) * rate,
      this.box.w * rate, this.box.h * rate);
  }

  stepZoom(inward) {
    this.zoom(inward ? 1 / ZOOM_STEP : ZOOM_STEP);
  }

  pan(dx, dy) {
    this.moveCamera(this.box.x + dx, this.box.y + dy, this.box.w, this.box.h);
  }

  moveCamera(x, y, w, h) {
    const bounds = this.bounds;
    if (!bounds) return;
    this.view = {
      x: clamp(x, bounds.x - w * .74, bounds.x + bounds.w - w * .26),
      y: clamp(y, bounds.y - h * .74, bounds.y + bounds.h - h * .26),
      w, h,
    };
    this.update();
  }

  activate(target, focus = false) {
    if (target?.dataset.person) this.choose(target.dataset.person, {focus});
  }

  pointerDown(event) {
    if (event.button !== 0) return;
    this.svg.setPointerCapture(event.pointerId);
    this.pointers.set(event.pointerId, event);
    this.drag = this.pointers.size === 1
      ? {target: event.target.closest('[data-person]'), x: event.clientX, y: event.clientY}
      : null;
  }

  pointerMove(event) {
    const previous = this.pointers.get(event.pointerId);
    if (!previous) return;
    this.pointers.set(event.pointerId, event);
    if (this.pointers.size > 1) {
      const other = [...this.pointers.values()].find(pointer => pointer.pointerId !== event.pointerId);
      const before = Math.hypot(previous.clientX - other.clientX, previous.clientY - other.clientY);
      const after = Math.hypot(event.clientX - other.clientX, event.clientY - other.clientY);
      if (before > 5 && after > 5) {
        const oldCenter = this.point({clientX: (previous.clientX + other.clientX) / 2,
          clientY: (previous.clientY + other.clientY) / 2});
        const center = this.point({clientX: (event.clientX + other.clientX) / 2,
          clientY: (event.clientY + other.clientY) / 2});
        this.pan(oldCenter.x - center.x, oldCenter.y - center.y);
        const change = clamp(Math.log(before / after) * .58, -.12, .12);
        this.zoom(Math.exp(change), oldCenter.x, oldCenter.y);
      }
      return;
    }
    if (!this.drag) return;
    if (Math.hypot(event.clientX - this.drag.x, event.clientY - this.drag.y) > 4) this.drag.moved = true;
    if (!this.drag.moved) return;
    const p = this.point(event), old = this.point(previous);
    this.pan(old.x - p.x, old.y - p.y);
  }

  pointerEnd(event, cancel = false) {
    if (!this.pointers.delete(event.pointerId) || !this.drag) return;
    const {target, moved} = this.drag;
    this.drag = null;
    if (!cancel && !moved) this.activate(target);
  }

  key(event) {
    if (event.key === '+' || event.key === '-') {
      event.preventDefault();
      this.stepZoom(event.key === '+');
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      this.activate(event.target, true);
      return;
    }
    const offsets = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]};
    if (!Object.hasOwn(offsets, event.key)) return;
    event.preventDefault();
    const [dx, dy] = offsets[event.key];
    this.pan(dx * this.box.w / 12, dy * this.box.h / 12);
  }
}
