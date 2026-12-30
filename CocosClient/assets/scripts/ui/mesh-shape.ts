import { _decorator, SpriteFrame, Texture2D, UIRenderer, builtinResMgr } from 'cc';
const { ccclass } = _decorator;

type Texture = SpriteFrame['texture'];

/** Floats per vertex handed to setMesh: x, y, u, v, r, g, b, a (colours 0-1). */
export const VERT = 8;

/** UIRenderer keeps these members internal; only this file touches them. */
interface RendererInternals {
    _assembler: unknown;
    _renderData: any;
    _instanceMaterialType: number;
    _useVertexOpacity: boolean;
    _flagChangedVersion: number;
    requestRenderData(): any;
}

const assembler = {
    updateRenderData(shape: MeshShape): void { shape.syncRenderData(); },
    fillBuffers(shape: MeshShape): void { shape.writeBuffers(); },
};

/** Draws any triangle mesh with per-vertex colours in one draw call. */
@ccclass('MeshShape')
export class MeshShape extends UIRenderer {
    private verts: number[] = [];
    private indices: number[] = [];
    private shifted: Uint16Array | null = null;
    private shiftedFrom = -1;
    private tex: Texture | null = null;
    private lastOpacity = -1;

    private get self(): RendererInternals { return this as unknown as RendererInternals; }

    constructor() {
        super();
        this.self._useVertexOpacity = true;
        this.self._instanceMaterialType = 1; // colour and texture
    }

    /** Without a texture the mesh is drawn in its vertex colours alone. */
    setMesh(verts: number[], indices: number[], texture: Texture | null = null): void {
        this.verts = verts;
        this.indices = indices;
        const tex = texture || builtinResMgr.get<Texture2D>('white-texture');
        const data = this.self._renderData;
        if (data) {
            if (tex !== this.tex) data.textureDirty = true;
            this.allocate(data);
        }
        this.tex = tex;
        this.markForUpdateRenderData();
    }

    protected _flushAssembler(): void {
        this.self._assembler = assembler;
        if (this.self._renderData) return;
        const data = this.self.requestRenderData();
        this.allocate(data);
    }

    private allocate(data: any): void {
        data.resize(this.verts.length / VERT, this.indices.length);
        data.vertDirty = true;
        this.shiftedFrom = -1;
    }

    syncRenderData(): void {
        const data = this.self._renderData;
        if (data && this.tex) data.updateRenderData(this, this.tex);
    }

    protected _canRender(): boolean {
        return super._canRender() && this.indices.length > 0 && !!this.tex;
    }

    protected _render(batcher: any): void {
        batcher.commitComp(this, this.self._renderData, this.tex, assembler, null);
    }

    writeBuffers(): void {
        const data = this.self._renderData;
        const chunk = data && data.chunk;
        if (!chunk) return;
        const node = this.node as any;
        const opacity: number = node._uiProps.opacity;
        const moved = this.self._flagChangedVersion !== node.flagChangedVersion;
        if (moved || data.vertDirty || opacity !== this.lastOpacity) {
            this.lastOpacity = opacity;
            this.self._flagChangedVersion = node.flagChangedVersion;
            data.vertDirty = false;
            const m = this.node.worldMatrix;
            const vb: Float32Array = chunk.vb;
            const src = this.verts;
            const stride: number = data.floatStride;
            for (let i = 0, o = 0; i < src.length; i += VERT, o += stride) {
                const x = src[i];
                const y = src[i + 1];
                vb[o] = m.m00 * x + m.m04 * y + m.m12;
                vb[o + 1] = m.m01 * x + m.m05 * y + m.m13;
                vb[o + 2] = m.m14;
                vb[o + 3] = src[i + 2];
                vb[o + 4] = src[i + 3];
                vb[o + 5] = src[i + 4];
                vb[o + 6] = src[i + 5];
                vb[o + 7] = src[i + 6];
                vb[o + 8] = src[i + 7] * opacity;
            }
            chunk.meshBuffer.setDirty();
        }
        if (this.shiftedFrom !== chunk.vertexOffset || !this.shifted) {
            this.shiftedFrom = chunk.vertexOffset;
            this.shifted = Uint16Array.from(this.indices, i => i + chunk.vertexOffset);
        }
        data.accessor.appendIndices(chunk.bufferId, this.shifted);
    }
}
