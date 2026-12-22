import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CityPanel } from "@/components/city/CityPanel";
import { cities, MOON_ID } from "@/data/cities";
import { locations } from "@/data/locations";

describe("CityPanel", () => {
  it("has somewhere to fly to for every card", () => {
    for (const location of locations) {
      expect(location.id === MOON_ID || cities[location.id]).toBeTruthy();
    }
  });

  it("shows every role with its dates and description", () => {
    render(<CityPanel cityId="atlanta" onClose={() => {}} />);
    const atlanta = locations.find((l) => l.id === "atlanta")!;
    for (const entry of atlanta.subEntries) {
      expect(screen.getByText(entry.role)).toBeInTheDocument();
      expect(screen.getByText(entry.date)).toBeInTheDocument();
      expect(screen.getByText(entry.description)).toBeInTheDocument();
    }
  });

  it("closes from the button and from Escape", async () => {
    const onClose = jest.fn();
    render(<CityPanel cityId="tokyo" onClose={onClose} />);
    await userEvent.click(screen.getByRole("button", { name: /back to orbit/i }));
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
