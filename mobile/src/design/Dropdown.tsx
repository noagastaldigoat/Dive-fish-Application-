import { useRef, useState, type ComponentRef } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { CheckIcon, ChevronDown } from './icons';
import { color, font } from './tokens';

export interface Option<T extends string> {
  value: T;
  label: string;
  sub?: string;
}

const MENU_WIDTH = 260;
const EDGE = 16;

/**
 * A button that shows the current choice and opens a short menu under it.
 * `title` is the big heading version, used for the island name on Home.
 */
export function Dropdown<T extends string>({ label, value, options, onChange, title = false }: {
  /** What is being chosen, for screen readers: "Island". */
  label: string;
  value: T;
  options: Option<T>[];
  onChange: (v: T) => void;
  title?: boolean;
}) {
  const btn = useRef<ComponentRef<typeof View>>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const win = useWindowDimensions();
  const current = options.find((o) => o.value === value)?.label ?? '';

  const open = () =>
    btn.current?.measureInWindow((x, y, w, h) => {
      // Line up with the button's left edge, or its right edge near the side of the screen.
      const left = x + MENU_WIDTH + EDGE > win.width ? x + w - MENU_WIDTH : x;
      const height = Math.min(options.length * 56, win.height - 2 * EDGE);
      setAt({ x: Math.max(EDGE, left), y: Math.max(EDGE, Math.min(y + h + 6, win.height - EDGE - height)) });
    });

  return (
    <>
      <Pressable
        ref={btn}
        onPress={open}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${current}. Change`}
        accessibilityState={{ expanded: !!at }}
        style={title ? s.titleBtn : s.btn}
      >
        <Text style={title ? s.titleText : s.btnText}>{current}</Text>
        <ChevronDown color={color.ink} size={title ? 24 : 18} />
      </Pressable>
      <Modal visible={!!at} transparent animationType="fade" onRequestClose={() => setAt(null)}>
        <Pressable accessibilityLabel="Close menu" onPress={() => setAt(null)} style={s.backdrop} />
        <View accessibilityRole="menu" accessibilityLabel={label} style={[s.menu, { left: at?.x ?? 0, top: at?.y ?? 0, maxHeight: win.height - (at?.y ?? 0) - EDGE }]}>
          <ScrollView>
            {options.map((o, i) => {
              const on = o.value === value;
              return (
                <Pressable
                  key={o.value}
                  accessibilityRole="menuitem"
                  accessibilityState={{ selected: on }}
                  onPress={() => {
                    setAt(null);
                    if (!on) onChange(o.value);
                  }}
                  style={[s.item, i > 0 && s.itemLine, on && { backgroundColor: color.page }]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={s.itemText}>{o.label}</Text>
                    {o.sub ? <Text style={s.itemSub}>{o.sub}</Text> : null}
                  </View>
                  {on && <CheckIcon color={color.ink} />}
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      </Modal>
    </>
  );
}

const s = StyleSheet.create({
  titleBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, alignSelf: 'flex-start' },
  titleText: { fontFamily: font.display, fontSize: 26, color: color.ink },
  btn: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, borderWidth: 1.5, borderColor: color.ink, borderRadius: 12, backgroundColor: color.card, paddingLeft: 14, paddingRight: 10 },
  btnText: { fontFamily: font.bodySemi, fontSize: 15, color: color.ink },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(26,30,36,0.28)' },
  menu: { position: 'absolute', width: MENU_WIDTH, backgroundColor: color.card, borderWidth: 1.5, borderColor: color.ink, borderRadius: 14, overflow: 'hidden' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 14, paddingVertical: 7 },
  itemLine: { borderTopWidth: 1, borderTopColor: color.border },
  itemText: { fontFamily: font.bodySemi, fontSize: 16, color: color.ink },
  itemSub: { fontFamily: font.body, fontSize: 14, color: color.muted, marginTop: 1 },
});
