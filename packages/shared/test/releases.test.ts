import { describe, expect, it } from "vitest";
import { introToShow, LATEST_RELEASE, RELEASES, unseenReleases } from "../src/releases.js";

describe("«Что нового» и обучение", () => {
  it("идентификаторы уникальны, новые сверху", () => {
    const ids = RELEASES.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    const dates = RELEASES.map((r) => r.date);
    expect([...dates].sort().reverse()).toEqual(dates);
    expect(LATEST_RELEASE).toBe(ids[0]);
  });

  it("непросмотренные — всё, что новее последнего просмотренного", () => {
    expect(unseenReleases(LATEST_RELEASE)).toEqual([]);
    expect(unseenReleases(RELEASES[2].id)).toEqual([RELEASES[0].id, RELEASES[1].id]);
    // Ничего не смотрел или неизвестный идентификатор — последние три
    expect(unseenReleases(null)).toHaveLength(3);
    expect(unseenReleases("removed-release")).toHaveLength(3);
  });

  it("новому пользователю — обучение, после обновления — «Что нового», иначе ничего", () => {
    expect(introToShow({ tourDone: false, seenRelease: null })).toBe("tour");
    expect(introToShow({ tourDone: true, seenRelease: null })).toBe("whatsNew");
    expect(introToShow({ tourDone: true, seenRelease: RELEASES[1].id })).toBe("whatsNew");
    expect(introToShow({ tourDone: true, seenRelease: LATEST_RELEASE })).toBeNull();
  });
});
