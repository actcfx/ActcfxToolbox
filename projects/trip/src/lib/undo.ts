// 復原和重做：每個使用者操作是一步，只復原自己的修改。
import * as Y from "yjs";
import { LOCAL_ORIGIN } from "./ops";
import { rootMap } from "./ydoc";

type Steps = Y.UndoManager["undoStack"];

/**
 * 欄位在某一步之後又被寫入時，Yjs 會當成其他人的修改，跳過那一步，改成復原更早的一步。
 * 但是後來的內容可能是這台裝置自己寫的（例如系統查詢到的交通時間）。
 * 所以復原前先檢查：後來的內容全部來自這台裝置，就算進那一步；只要有其他人的修改，就不算，復原不會蓋掉它。
 */
function claimOwnWrites(doc: Y.Doc, steps: Steps): void {
    doc.transact((tr) => {
        for (const step of steps) {
            const later: { clock: number; len: number }[] = [];
            const claim = (struct: Y.Item | Y.GC) => {
                // parentSub 是欄位名稱；清單裡的項目沒有欄位名稱，不需要處理
                if (!(struct instanceof Y.Item) || struct.parentSub === null) return;
                const own: typeof later = [];
                for (let next = struct.right; next; next = next.right) {
                    if (next.id.client !== doc.clientID) return;
                    own.push({ clock: next.id.clock, len: next.length });
                }
                later.push(...own);
            };
            Y.iterateDeletedStructs(tr, step.deletions, claim);
            Y.iterateDeletedStructs(tr, step.insertions, claim);
            if (!later.length) continue;
            const added = Y.createDeleteSet();
            added.clients.set(doc.clientID, later);
            step.insertions = Y.mergeDeleteSets([step.insertions, added]);
        }
    });
}

class TripUndoManager extends Y.UndoManager {
    undo() {
        claimOwnWrites(this.doc, this.undoStack);
        return super.undo();
    }

    redo() {
        claimOwnWrites(this.doc, this.redoStack);
        return super.redo();
    }
}

export function createUndoManager(doc: Y.Doc): Y.UndoManager {
    return new TripUndoManager(rootMap(doc), { trackedOrigins: new Set([LOCAL_ORIGIN]), captureTimeout: 0 });
}
