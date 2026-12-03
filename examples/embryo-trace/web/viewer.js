"use strict";

class EmbryoViewer {
  constructor(canvas, onSelect) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.onSelect = onSelect;
    this.cells = [];
    this.projected = [];
    this.reset();
    new ResizeObserver(() => this.draw()).observe(canvas);
    canvas.addEventListener("pointerdown", event => {
      this.drag = {x: event.clientX, y: event.clientY, moved: false};
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener("pointermove", event => {
      if (!this.drag) return;
      const dx = event.clientX - this.drag.x, dy = event.clientY - this.drag.y;
      if (!this.drag.moved && Math.hypot(dx, dy) < 3) return;
      this.drag = {x: event.clientX, y: event.clientY, moved: true};
      this.rotate(dx, dy);
    });
    canvas.addEventListener("pointerup", event => {
      if (this.drag && !this.drag.moved) {
        const rect = canvas.getBoundingClientRect();
        const cell = [...this.projected].reverse().find(point =>
          Math.hypot(point.x - event.clientX + rect.left, point.y - event.clientY + rect.top) < point.screenRadius);
        if (cell) this.onSelect(cell.id);
      }
      this.drag = null;
    });
    canvas.addEventListener("pointercancel", () => { this.drag = null; });
    canvas.addEventListener("wheel", event => {
      event.preventDefault();
      this.zoom = Math.min(1.65, Math.max(.65, this.zoom * Math.exp(-event.deltaY * .001)));
      this.draw();
    }, {passive: false});
    canvas.addEventListener("keydown", event => {
      const steps = {ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20]};
      if (!(event.key in steps)) return;
      event.preventDefault();
      this.rotate(...steps[event.key]);
    });
  }

  reset() {
    this.yaw = -.18;
    this.pitch = .19;
    this.zoom = 1;
    this.draw();
  }

  rotate(dx, dy) {
    this.yaw += dx * .009;
    this.pitch = Math.max(-1.35, Math.min(1.35, this.pitch + dy * .009));
    this.draw();
  }

  set(cells, selected, contact) {
    this.cells = cells;
    this.selected = selected;
    this.contact = contact;
    this.draw();
  }

  transform([x, y, z]) {
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const depth = z * cy - x * sy;
    return [x * cy + z * sy, y * cp - depth * sp, y * sp + depth * cp];
  }

  project([x, y, z]) {
    const perspective = 5.8 / (5.8 - z);
    return {x: this.width / 2 + x * this.scale * perspective,
      y: this.height / 2 - y * this.scale * perspective, z, perspective};
  }

  shell() {
    const {ctx, width, height, scale} = this;
    ctx.save();
    ctx.translate(width / 2, height / 2);
    for (let loop = 0; loop < 3; loop++) {
      ctx.beginPath();
      for (let step = 0; step <= 90; step++) {
        const t = step / 90 * Math.PI * 2;
        const [x, y] = this.transform([Math.cos(t) * 2.02, Math.sin(t) * 1.44 * Math.cos(loop * 1.03),
          Math.sin(t) * 1.44 * Math.sin(loop * 1.03)]);
        if (step === 0) ctx.moveTo(x * scale, -y * scale);
        else ctx.lineTo(x * scale, -y * scale);
      }
      ctx.strokeStyle = loop === 0 ? "#749b9c67" : "#7ca3ab37";
      ctx.setLineDash(loop === 0 ? [] : [3, 6]);
      ctx.stroke();
    }
    ctx.restore();
  }

  draw() {
    const {canvas, ctx} = this;
    const {width, height} = canvas.getBoundingClientRect();
    if (!width || !height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pixelsWide = Math.round(width * dpr), pixelsHigh = Math.round(height * dpr);
    if (canvas.width !== pixelsWide) canvas.width = pixelsWide;
    if (canvas.height !== pixelsHigh) canvas.height = pixelsHigh;
    this.width = width;
    this.height = height;
    this.scale = Math.min(width * .208, height * .279) * this.zoom;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = "#80aeb22f";
    for (let x = 12; x < width; x += 18) {
      for (let y = 12; y < height; y += 18) ctx.fillRect(x, y, 1, 1);
    }
    this.shell();
    this.projected = this.cells.map(cell => {
      const position = this.transform(cell.position);
      const center = this.project(position);
      return {...cell, ...center, screenRadius: cell.radius * this.scale * center.perspective};
    }).sort((a, b) => a.z - b.z);
    for (const cell of this.projected) this.paintCell(cell);
    if (this.contact) this.paintContact(this.contact);
    for (const cell of this.projected) this.paintLabel(cell);
  }

  paintCell(cell) {
    const {ctx} = this;
    const {x, y, screenRadius: r, id} = cell;
    const selected = id === this.selected;
    const neighbor = id === this.contact?.neighbor;
    const anterior = id.startsWith("AB");
    let colors = anterior ? ["#b1efd9", "#489889", "#25545a", "#183138"] : ["#e8cea5", "#af805b", "#624d4c", "#352f39"];
    if (selected) colors = ["#d3ffe0", "#71d7ac", "#347b6d", "#1f4548"];
    if (neighbor) colors = ["#fff3c6", "#e6ab69", "#965f3d", "#4c3436"];
    const gradient = ctx.createRadialGradient(x - r * .34, y - r * .43, r * .06, x, y, r);
    [0, .49, .82, 1].forEach((stop, index) => gradient.addColorStop(stop, colors[index]));
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = gradient;
    ctx.shadowColor = selected ? "#76ffb879" : neighbor ? "#ffd18280" : "#0b171e90";
    ctx.shadowBlur = selected || neighbor ? 23 : 10;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = selected ? "#a9ffce" : neighbor ? "#ffdb99" : colors[1];
    ctx.lineWidth = selected || neighbor ? 1.8 : 1;
    ctx.stroke();
    ctx.clip();
    ctx.fillStyle = "#d3f8e21d";
    for (let i = 0; i < 170; i++) {
      const px = x + (Math.sin(i * 31.13) * r);
      const py = y + (Math.sin(i * 73.43) * r);
      ctx.beginPath();
      ctx.arc(px, py, .45 + (i % 4) * .19, 0, 2 * Math.PI);
      ctx.fill();
    }
    ctx.restore();
  }

  paintContact(hit) {
    const source = this.projected.find(p => p.id === hit.daughter);
    const target = this.projected.find(p => p.id === hit.neighbor);
    if (!source || !target) return;
    const {ctx} = this;
    const weight = source.screenRadius / (source.screenRadius + target.screenRadius);
    const x = source.x + (target.x - source.x) * weight;
    const y = source.y + (target.y - source.y) * weight;
    ctx.save();
    ctx.strokeStyle = "#ffe4a4";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([3, 5]);
    ctx.beginPath();
    ctx.moveTo(source.x, source.y);
    ctx.lineTo(target.x, target.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fillStyle = "#ffdf9b";
    ctx.shadowColor = "#ffe4a4";
    ctx.shadowBlur = 15;
    ctx.fill();
    ctx.restore();
  }

  paintLabel(cell) {
    const {ctx} = this;
    ctx.font = "600 13px -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const width = ctx.measureText(cell.id).width + 14;
    ctx.beginPath();
    ctx.roundRect(cell.x - width / 2, cell.y - 10, width, 20, 8);
    ctx.fillStyle = "#101d22dc";
    ctx.fill();
    ctx.fillStyle = cell.id === this.selected ? "#b5ffdb" : "#f0f7ed";
    ctx.fillText(cell.id, cell.x, cell.y + .5);
  }
}
