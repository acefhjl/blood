// The simulation is a Blood program compiled to WebAssembly, packed into this page as text.

const bytesOf = text => Uint8Array.from(atob(text), c => c.charCodeAt(0))

class Engine {
  static async load(text) {
    const engine = new Engine()
    engine.module = await WebAssembly.compile(bytesOf(text))
    await engine.start()
    return engine
  }

  async start() {
    this.code = (await WebAssembly.instantiate(this.module, {})).exports
    this.spare = {}
  }

  // A buffer in the simulation's memory, reused between frames and grown when needed.
  room(name, bytes) {
    const had = this.spare[name]
    if (had && had.bytes >= bytes) return had
    if (had) this.code.blood_free(had.at, had.bytes)
    return this.spare[name] = { at: this.code.blood_alloc(bytes, 16) >>> 0, bytes }
  }

  open(width, height) { this.world = this.code.eddy_open(width, height) }

  floats(name, most) {
    this.count(name, most)
    return this.seen
  }

  // Asks for a list and leaves it in `seen`. The answer is how many items it holds.
  count(name, most) {
    const room = this.room(name, most * 4)
    const count = this.code['eddy_read_' + name](this.world, room.at, most)
    this.seen = new Float32Array(this.code.memory.buffer, room.at, most)
    return count
  }

  schema() {
    const room = this.room('text', 1 << 17)
    const length = this.code.eddy_read_schema(room.at, 1 << 17)
    return JSON.parse(new TextDecoder().decode(new Uint8Array(this.code.memory.buffer, room.at, length)))
  }

  info() {
    const v = this.floats('info', 12)
    return { flowX: v[0], flowY: v[1], dyeX: v[2], dyeY: v[3], sparks: v[4], drops: v[5], walled: v[6] > 0, ramp: v[7], width: v[8], height: v[9], time: v[10], props: v[11] }
  }

  readCode() {
    const room = this.room('text', 1 << 17)
    const length = this.code.eddy_read_code(this.world, room.at, room.bytes)
    return new TextDecoder().decode(new Uint8Array(this.code.memory.buffer, room.at, length))
  }

  writeCode(text, keepQuality) {
    const bytes = new TextEncoder().encode(text)
    if (bytes.length > 16384) return false
    const room = this.room('text', 1 << 17)
    new Uint8Array(this.code.memory.buffer, room.at, bytes.length).set(bytes)
    return !!this.code.eddy_write_code(this.world, room.at, bytes.length, keepQuality)
  }

  // Which Blood function stopped, for the message after a crash.
  trap() {
    try {
      const at = this.code.__blood_last_trap_ptr() >>> 0, view = new DataView(this.code.memory.buffer, at, 16)
      const name = view.getUint32(8, true), length = view.getUint32(12, true)
      return length ? new TextDecoder().decode(new Uint8Array(this.code.memory.buffer, name, length)) : 'the simulation'
    } catch { return 'the simulation' }
  }
}
