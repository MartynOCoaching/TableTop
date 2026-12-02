import React, { useMemo, useState } from 'react';
import {
  AlignLeft,
  Check,
  DollarSign,
  MonitorPlay,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Star,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { MenuCategory, MenuItem, MenuItemOption } from '../types';
import { MediaAsset } from './MediaAsset';
import { MediaDropzone, UploadedMediaResult } from './MediaDropzone';

interface MenuManagerProps {
  categories: MenuCategory[];
  items: MenuItem[];
  onCategoriesChange: (next: MenuCategory[]) => void;
  onItemsChange: (next: MenuItem[]) => void;
  onPreviewMenu: (categoryId?: string, openEmulator?: boolean) => void;
}

function getMenuItemCategoryIds(item: Pick<MenuItem, 'categoryId' | 'categoryIds'>): string[] {
  const rawIds =
    Array.isArray(item.categoryIds) && item.categoryIds.length > 0
      ? item.categoryIds
      : item.categoryId
        ? [item.categoryId]
        : [];
  return Array.from(new Set(rawIds.filter(Boolean)));
}

export const MenuManager: React.FC<MenuManagerProps> = ({
  categories,
  items,
  onCategoriesChange,
  onItemsChange,
  onPreviewMenu,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isAddingItem, setIsAddingItem] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [showAddCategory, setShowAddCategory] = useState(false);
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [optionsError, setOptionsError] = useState<string | null>(null);

  const [formState, setFormState] = useState<Partial<MenuItem>>({
    name: '',
    categoryId: categories[0]?.id ?? '',
    categoryIds: categories[0]?.id ? [categories[0].id] : [],
    price: 14.0,
    options: [],
    description: '',
    dietaryNotes: '',
    available: true,
    featured: false,
  });

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      const itemCatIds = getMenuItemCategoryIds(item);
      const matchesCat = selectedCategory === 'all' || itemCatIds.includes(selectedCategory);
      const q = searchQuery.trim().toLowerCase();
      const matchesQuery =
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.dietaryNotes.toLowerCase().includes(q);
      return matchesCat && matchesQuery;
    });
  }, [items, selectedCategory, searchQuery]);

  const categoryNameMap = useMemo(() => {
    const map = new Map<string, string>();
    categories.forEach((c) => map.set(c.id, c.name));
    return map;
  }, [categories]);

  const openNewItemForm = () => {
    const initialCategoryId =
      selectedCategory === 'all' ? (categories[0]?.id ?? '') : selectedCategory;
    setEditingItemId(null);
    setCategoryError(null);
    setOptionsError(null);
    setFormState({
      name: '',
      categoryId: initialCategoryId,
      categoryIds: initialCategoryId ? [initialCategoryId] : [],
      price: 15.0,
      options: [],
      description: '',
      dietaryNotes: '',
      mediaUrl: undefined,
      mediaAssetId: undefined,
      available: true,
      featured: false,
    });
    setIsAddingItem(true);
  };

  const openEditItem = (item: MenuItem) => {
    const assignedIds = getMenuItemCategoryIds(item);
    setIsAddingItem(false);
    setEditingItemId(item.id);
    setCategoryError(null);
    setOptionsError(null);
    setFormState({
      ...item,
      categoryId: assignedIds[0] ?? item.categoryId,
      categoryIds: assignedIds,
      options: Array.isArray(item.options) ? item.options.map((opt) => ({ ...opt })) : [],
    });
  };

  const closeForm = () => {
    setIsAddingItem(false);
    setEditingItemId(null);
    setCategoryError(null);
    setOptionsError(null);
  };

  const addOptionRow = () => {
    setOptionsError(null);
    setFormState((prev) => {
      const current = Array.isArray(prev.options) ? prev.options : [];
      if (current.length >= 30) return prev;
      const nextOption: MenuItemOption = {
        id: `opt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: '',
        price: 0,
      };
      return {
        ...prev,
        options: [...current, nextOption],
      };
    });
  };

  const updateOptionRow = (optionId: string, patch: Partial<MenuItemOption>) => {
    setOptionsError(null);
    setFormState((prev) => ({
      ...prev,
      options: (Array.isArray(prev.options) ? prev.options : []).map((opt) =>
        opt.id === optionId ? { ...opt, ...patch } : opt
      ),
    }));
  };

  const removeOptionRow = (optionId: string) => {
    setOptionsError(null);
    setFormState((prev) => ({
      ...prev,
      options: (Array.isArray(prev.options) ? prev.options : []).filter(
        (opt) => opt.id !== optionId
      ),
    }));
  };

  const toggleFormCategory = (catId: string) => {
    setFormState((prev) => {
      const currentIds = Array.isArray(prev.categoryIds)
        ? prev.categoryIds
        : prev.categoryId
          ? [prev.categoryId]
          : [];
      const exists = currentIds.includes(catId);
      const nextIds = exists
        ? currentIds.filter((id) => id !== catId)
        : [...currentIds, catId];
      if (nextIds.length > 0) {
        setCategoryError(null);
      }
      return {
        ...prev,
        categoryId: nextIds[0] ?? '',
        categoryIds: nextIds,
      };
    });
  };

  const handlePhotoUpload = (results: UploadedMediaResult[]) => {
    const first = results[0];
    if (!first) return;
    setFormState((prev) => ({
      ...prev,
      mediaUrl: first.mediaUrl,
      mediaAssetId: first.mediaAssetId,
    }));
  };

  const handleSaveItem = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = formState.name?.trim();
    if (!cleanName) return;

    const rawSelectedIds = Array.isArray(formState.categoryIds)
      ? formState.categoryIds
      : formState.categoryId
        ? [formState.categoryId]
        : [];
    const selectedIds = Array.from(new Set(rawSelectedIds.filter(Boolean)));

    if (categories.length > 0 && selectedIds.length === 0) {
      setCategoryError('Select at least one category for this menu item.');
      return;
    }

    const rawOptions = Array.isArray(formState.options) ? formState.options : [];
    const hasUnlabeledPricedOption = rawOptions.some(
      (opt) => !opt.label.trim() && Number(opt.price) > 0
    );
    if (hasUnlabeledPricedOption) {
      setOptionsError(
        'Enter an option label (e.g. Small, Large) for every priced option, or remove empty rows.'
      );
      return;
    }

    const cleanedOptions: MenuItemOption[] = rawOptions
      .map((opt, idx) => ({
        id: opt.id || `opt-${Date.now()}-${idx}`,
        label: opt.label.trim().slice(0, 80),
        price: Math.max(0, Number(opt.price) || 0),
      }))
      .filter((opt) => opt.label.length > 0)
      .slice(0, 30);

    const finalCategoryIds = selectedIds.length > 0 ? selectedIds : ['cat-uncategorized'];
    const primaryCategoryId = finalCategoryIds[0];
    const enteredPrice = Math.max(0, Number(formState.price) || 0);
    const price =
      cleanedOptions.length > 0 && enteredPrice === 0
        ? Math.min(...cleanedOptions.map((opt) => opt.price))
        : enteredPrice;

    if (editingItemId) {
      onItemsChange(
        items.map((item) =>
          item.id === editingItemId
            ? {
                ...item,
                name: cleanName,
                categoryId: primaryCategoryId,
                categoryIds: finalCategoryIds,
                price,
                options: cleanedOptions.length > 0 ? cleanedOptions : undefined,
                description: formState.description?.trim() ?? '',
                dietaryNotes: formState.dietaryNotes?.trim() ?? '',
                mediaUrl: formState.mediaUrl,
                mediaAssetId: formState.mediaAssetId,
                available: formState.available ?? true,
                featured: formState.featured ?? false,
              }
            : item
        )
      );
    } else {
      const newItem: MenuItem = {
        id: `item-${Date.now()}`,
        categoryId: primaryCategoryId,
        categoryIds: finalCategoryIds,
        name: cleanName,
        description: formState.description?.trim() ?? '',
        price,
        ...(cleanedOptions.length > 0 ? { options: cleanedOptions } : {}),
        dietaryNotes: formState.dietaryNotes?.trim() ?? '',
        mediaUrl: formState.mediaUrl,
        mediaAssetId: formState.mediaAssetId,
        available: formState.available ?? true,
        featured: formState.featured ?? false,
      };
      onItemsChange([newItem, ...items]);
    }

    const previewCategoryId = finalCategoryIds.includes(selectedCategory)
      ? selectedCategory
      : primaryCategoryId;
    onPreviewMenu(previewCategoryId, false);
    closeForm();
  };

  const handleAddCategory = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newCategoryName.trim();
    if (!clean) return;
    const id = `cat-${Date.now()}`;
    onCategoriesChange([...categories, { id, name: clean }]);
    setNewCategoryName('');
    setShowAddCategory(false);
    setSelectedCategory(id);
  };

  const toggleAvailable = (id: string) => {
    onItemsChange(
      items.map((item) => (item.id === id ? { ...item, available: !item.available } : item))
    );
  };

  const toggleFeatured = (id: string) => {
    onItemsChange(
      items.map((item) => (item.id === id ? { ...item, featured: !item.featured } : item))
    );
  };

  const deleteItem = (id: string) => {
    onItemsChange(items.filter((item) => item.id !== id));
    if (editingItemId === id) closeForm();
  };

  const isFormOpen = isAddingItem || editingItemId !== null;

  return (
    <div className="space-y-5">
      {/* Header Card */}
      <div className="rounded-[24px] border border-white/90 bg-white px-5 py-4.5 shadow-[0_6px_24px_rgba(15,23,42,0.05)] flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg sm:text-xl font-display font-semibold tracking-tight text-slate-900">
            Tabletop Menu
          </h2>
          <p className="text-xs text-slate-500 mt-1 leading-relaxed">
            Update items, pricing, dietary notes, and 86’d availability across all guest tables.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onPreviewMenu(selectedCategory === 'all' ? undefined : selectedCategory)}
            className="min-h-[42px] inline-flex items-center gap-2 rounded-2xl border border-slate-200/90 bg-white px-4 py-2 text-xs font-semibold text-[#008b96] shadow-[0_2px_10px_rgba(15,23,42,0.05)] hover:bg-[#ecfeff] hover:border-[#00a8b5]/40 transition-all whitespace-nowrap shrink-0"
          >
            <MonitorPlay className="w-4 h-4" aria-hidden="true" />
            Open Menu View
          </button>
          <button
            type="button"
            onClick={openNewItemForm}
            className="min-h-[42px] inline-flex items-center gap-2 rounded-2xl bg-[#00a8b5] hover:bg-[#0095a1] px-4.5 py-2 text-xs font-semibold text-white shadow-[0_6px_16px_rgba(0,168,181,0.28)] transition-all whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Add Menu Item
          </button>
        </div>
      </div>

      {/* Add / Edit Item Form */}
      {isFormOpen && (
        <form
          onSubmit={handleSaveItem}
          className="rounded-[26px] border border-white/90 bg-[#f8fafc] shadow-[0_14px_38px_rgba(15,23,42,0.08)] overflow-hidden"
        >
          <div className="flex items-center justify-between bg-white border-b border-slate-100 px-5 py-4">
            <h3 className="text-[15px] font-display font-semibold text-slate-900">
              {editingItemId ? 'Edit Menu Item' : 'New Menu Item'}
            </h3>
            <button
              type="button"
              onClick={closeForm}
              aria-label="Close menu item editor"
              className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div className="sm:col-span-2">
                <label className="block text-[13px] font-medium text-slate-600 mb-1.5">
                  Item Name
                </label>
                <div className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white px-3.5 py-2.5 shadow-[0_2px_10px_rgba(15,23,42,0.04)] focus-within:border-[#00a8b5] focus-within:ring-2 focus-within:ring-[#00a8b5]/15 transition-all">
                  <UtensilsCrossed className="w-[18px] h-[18px] text-[#008b96] shrink-0" aria-hidden="true" />
                  <input
                    type="text"
                    required
                    value={formState.name ?? ''}
                    onChange={(e) => setFormState({ ...formState, name: e.target.value })}
                    placeholder="e.g. Charred Octopus Flatbread"
                    className="w-full bg-transparent text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[13px] font-medium text-slate-600 mb-1.5">
                  {(formState.options?.length ?? 0) > 0 ? 'Base / Starting Price ($)' : 'Price ($)'}
                </label>
                <div className="flex items-center gap-2 rounded-2xl border border-slate-200/80 bg-white px-3.5 py-2.5 shadow-[0_2px_10px_rgba(15,23,42,0.04)] focus-within:border-[#00a8b5] focus-within:ring-2 focus-within:ring-[#00a8b5]/15 transition-all">
                  <DollarSign className="w-4 h-4 text-[#008b96] shrink-0" aria-hidden="true" />
                  <input
                    type="number"
                    step="0.25"
                    min="0"
                    required
                    value={formState.price ?? 0}
                    onChange={(e) => setFormState({ ...formState, price: Number(e.target.value) })}
                    className="w-full bg-transparent text-sm font-mono tabular-nums font-medium text-slate-900 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Item Options (e.g. Pizza sizes + prices) */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_2px_10px_rgba(15,23,42,0.04)] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div>
                  <div className="text-[13px] font-display font-semibold text-slate-900">
                    Options <span className="font-sans font-normal text-slate-500">(Sizes, portions, or variants)</span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Add text and a price for each option (for example: Small 10&quot; — $14.00, Large 16&quot; — $22.00).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={addOptionRow}
                  disabled={(formState.options?.length ?? 0) >= 30}
                  className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3 py-1.5 text-xs font-semibold text-[#008b96] shadow-xs hover:bg-[#ecfeff] hover:border-[#00a8b5]/40 disabled:opacity-40 whitespace-nowrap shrink-0 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Add Option
                </button>
              </div>

              {(formState.options?.length ?? 0) > 0 && (
                <div className="space-y-2.5 pt-1">
                  <div className="hidden sm:grid sm:grid-cols-[1fr_140px_36px] gap-2 text-[11px] font-medium text-slate-500 px-0.5">
                    <span>Option Text (e.g. Size / Variant)</span>
                    <span>Option Price ($)</span>
                    <span className="sr-only">Remove</span>
                  </div>
                  {(formState.options ?? []).map((opt, idx) => (
                    <div
                      key={opt.id}
                      className="grid grid-cols-1 sm:grid-cols-[1fr_140px_36px] gap-2 items-center"
                    >
                      <input
                        type="text"
                        maxLength={80}
                        value={opt.label}
                        onChange={(e) => updateOptionRow(opt.id, { label: e.target.value })}
                        placeholder={
                          idx === 0
                            ? 'e.g. Small 10"'
                            : idx === 1
                              ? 'e.g. Medium 14"'
                              : 'e.g. Large 18" or Gluten-Free'
                        }
                        className="w-full rounded-xl border border-slate-200/80 bg-[#f8fafc] px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#00a8b5] focus:bg-white focus:ring-2 focus:ring-[#00a8b5]/15 focus:outline-none transition-all"
                      />
                      <div className="relative">
                        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-[#008b96] font-mono">
                          $
                        </span>
                        <input
                          type="number"
                          step="0.25"
                          min="0"
                          max="50000"
                          value={opt.price}
                          onChange={(e) =>
                            updateOptionRow(opt.id, {
                              price: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          aria-label={`Price for option ${idx + 1}`}
                          className="w-full rounded-xl border border-slate-200/80 bg-[#f8fafc] pl-7 pr-3 py-2 text-sm text-slate-900 font-mono tabular-nums focus:border-[#00a8b5] focus:bg-white focus:ring-2 focus:ring-[#00a8b5]/15 focus:outline-none transition-all"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => removeOptionRow(opt.id)}
                        title="Remove option"
                        className="inline-flex items-center justify-center h-9 w-9 rounded-xl border border-slate-200/80 bg-white text-slate-400 hover:text-red-600 hover:border-red-200 hover:bg-red-50 transition-colors justify-self-end sm:justify-self-auto"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {optionsError && (
                <p className="text-xs font-medium text-red-600">{optionsError}</p>
              )}
            </div>

            <div className="space-y-3.5">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="block text-[13px] font-medium text-slate-600">
                    Categories <span className="font-normal text-slate-400">(Select one or more)</span>
                  </label>
                  <span className="text-xs font-mono font-medium text-[#008b96] tabular-nums">
                    {(formState.categoryIds?.length ?? 0)} selected
                  </span>
                </div>
                {categories.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-3 text-xs text-slate-500">
                    No categories yet — create a category below to organize menu items.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {categories.map((cat) => {
                      const selected = (formState.categoryIds ?? []).includes(cat.id);
                      return (
                        <label
                          key={cat.id}
                          className={`min-h-[42px] flex items-center gap-2.5 rounded-2xl border px-3.5 py-2 text-xs font-medium cursor-pointer transition-all select-none ${
                            selected
                              ? 'border-[1.5px] border-[#00a8b5] bg-[#ecfeff] text-slate-900 shadow-[0_2px_8px_rgba(0,168,181,0.12)]'
                              : 'border-slate-200/80 bg-white text-slate-600 shadow-[0_1px_4px_rgba(15,23,42,0.03)] hover:border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={selected}
                            onChange={() => toggleFormCategory(cat.id)}
                            className="rounded border-slate-300 accent-[#00a8b5] focus:ring-[#00a8b5]"
                          />
                          <span className="truncate">{cat.name}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
                {categoryError && (
                  <p className="text-xs font-medium text-red-600 mt-1.5">{categoryError}</p>
                )}
              </div>

              <div>
                <label className="block text-[13px] font-medium text-slate-600 mb-1.5">
                  Dietary / Pour Note
                </label>
                <div className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white px-3.5 py-2.5 shadow-[0_2px_10px_rgba(15,23,42,0.04)] focus-within:border-[#00a8b5] focus-within:ring-2 focus-within:ring-[#00a8b5]/15 transition-all">
                  <Sparkles className="w-[18px] h-[18px] text-[#008b96] shrink-0" aria-hidden="true" />
                  <input
                    type="text"
                    value={formState.dietaryNotes ?? ''}
                    onChange={(e) => setFormState({ ...formState, dietaryNotes: e.target.value })}
                    placeholder="e.g. Gluten-Free · 6.5% ABV"
                    className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-[13px] font-medium text-slate-600 mb-1.5">
                Description
              </label>
              <div className="flex items-start gap-3 rounded-2xl border border-slate-200/80 bg-white px-3.5 py-2.5 shadow-[0_2px_10px_rgba(15,23,42,0.04)] focus-within:border-[#00a8b5] focus-within:ring-2 focus-within:ring-[#00a8b5]/15 transition-all">
                <AlignLeft className="w-[18px] h-[18px] text-[#008b96] shrink-0 mt-0.5" aria-hidden="true" />
                <textarea
                  rows={2}
                  value={formState.description ?? ''}
                  onChange={(e) => setFormState({ ...formState, description: e.target.value })}
                  placeholder="Ingredients, tasting notes, or preparation style..."
                  className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none resize-y"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-center">
              <div className="sm:col-span-2">
                <MediaDropzone
                  onUpload={handlePhotoUpload}
                  acceptVideo={false}
                  compact
                  title={
                    formState.mediaUrl || formState.mediaAssetId
                      ? 'Drop a new photo to replace dish image'
                      : 'Drag and drop dish photo (optional)'
                  }
                  subtitle="JPG, PNG, WebP"
                />
              </div>
              <div className="flex items-center gap-3">
                {formState.mediaUrl || formState.mediaAssetId ? (
                  <div className="relative w-24 h-18 rounded-2xl overflow-hidden border border-slate-200/80 bg-slate-950 shadow-xs shrink-0">
                    <MediaAsset
                      src={formState.mediaUrl}
                      assetId={formState.mediaAssetId}
                      alt={formState.name || 'Dish'}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setFormState({ ...formState, mediaUrl: undefined, mediaAssetId: undefined })
                      }
                      title="Remove photo"
                      aria-label="Remove dish photo"
                      className="absolute top-1.5 right-1.5 rounded-lg bg-slate-950/75 p-1 text-white hover:bg-slate-950 transition-colors"
                    >
                      <X className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </div>
                ) : (
                  <span className="text-xs text-slate-400">No photo attached</span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-slate-200/80">
              <div className="flex flex-wrap items-center gap-5">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formState.available ?? true}
                    onChange={(e) => setFormState({ ...formState, available: e.target.checked })}
                    className="rounded border-slate-300 accent-[#00a8b5] focus:ring-[#00a8b5]"
                  />
                  Available to order
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formState.featured ?? false}
                    onChange={(e) => setFormState({ ...formState, featured: e.target.checked })}
                    className="rounded border-slate-300 accent-[#00a8b5] focus:ring-[#00a8b5]"
                  />
                  House favorite
                </label>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={closeForm}
                  className="min-h-[42px] rounded-2xl border border-slate-200/90 bg-white px-5 py-2 text-xs font-semibold text-[#008b96] shadow-[0_2px_10px_rgba(15,23,42,0.05)] hover:bg-slate-50 whitespace-nowrap shrink-0 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[42px] inline-flex items-center gap-1.5 rounded-2xl bg-[#00a8b5] hover:bg-[#0095a1] px-5 py-2 text-xs font-semibold text-white shadow-[0_6px_16px_rgba(0,168,181,0.28)] whitespace-nowrap shrink-0 transition-all"
                >
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  {editingItemId ? 'Save Changes' : 'Add to Menu'}
                </button>
              </div>
            </div>
          </div>
        </form>
      )}

      {/* Search & Category Filter Toolbar */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="flex-1 flex items-center gap-2.5 rounded-2xl border border-slate-200/80 bg-white px-3.5 py-2.5 shadow-[0_2px_10px_rgba(15,23,42,0.04)] focus-within:border-[#00a8b5] focus-within:ring-2 focus-within:ring-[#00a8b5]/15 transition-all">
            <Search className="w-4 h-4 text-[#008b96] shrink-0" aria-hidden="true" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search dishes, drinks, or dietary notes..."
              className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {showAddCategory ? (
            <form onSubmit={handleAddCategory} className="flex items-center gap-2">
              <input
                type="text"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder="Category name"
                autoFocus
                className="min-h-[42px] rounded-2xl border border-slate-200/80 bg-white px-3.5 py-2 text-xs font-medium text-slate-900 shadow-[0_2px_10px_rgba(15,23,42,0.04)] focus:border-[#00a8b5] focus:ring-2 focus:ring-[#00a8b5]/15 focus:outline-none"
              />
              <button
                type="submit"
                className="min-h-[42px] rounded-2xl bg-[#00a8b5] hover:bg-[#0095a1] px-4 py-2 text-xs font-semibold text-white shadow-[0_4px_12px_rgba(0,168,181,0.28)] whitespace-nowrap shrink-0 transition-all"
              >
                Add
              </button>
              <button
                type="button"
                onClick={() => setShowAddCategory(false)}
                aria-label="Cancel new category"
                className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setShowAddCategory(true)}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-2xl border border-slate-200/90 bg-white px-4 py-2 text-xs font-semibold text-[#008b96] shadow-[0_2px_10px_rgba(15,23,42,0.04)] hover:bg-[#ecfeff] hover:border-[#00a8b5]/40 transition-all whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              New Category
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1.5 rounded-2xl border border-slate-200/80 bg-white shadow-[0_2px_10px_rgba(15,23,42,0.04)]">
          <button
            type="button"
            onClick={() => setSelectedCategory('all')}
            className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-xl transition-all whitespace-nowrap shrink-0 tabular-nums ${
              selectedCategory === 'all'
                ? 'bg-[#00a8b5] text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            All ({items.length})
          </button>
          {categories.map((cat) => {
            const count = items.filter((i) => getMenuItemCategoryIds(i).includes(cat.id)).length;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setSelectedCategory(cat.id);
                  onPreviewMenu(cat.id, false);
                }}
                className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-xl transition-all whitespace-nowrap shrink-0 tabular-nums ${
                  selectedCategory === cat.id
                    ? 'bg-[#00a8b5] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                {cat.name} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Menu Items List */}
      {filteredItems.length === 0 ? (
        <div className="rounded-[24px] border border-white/90 bg-white px-6 py-12 text-center shadow-[0_6px_24px_rgba(15,23,42,0.05)]">
          <div className="w-12 h-12 rounded-2xl bg-[#ecfeff] border border-[#00a8b5]/20 flex items-center justify-center mx-auto mb-3">
            <UtensilsCrossed className="w-6 h-6 text-[#008b96]" aria-hidden="true" />
          </div>
          <p className="text-base font-display font-semibold text-slate-900">
            No matching menu items
          </p>
          <p className="text-xs text-slate-500 mt-1.5 max-w-sm mx-auto leading-relaxed">
            Clear your filter or add a new dish or drink to display on tabletop screens.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredItems.map((item) => (
            <div
              key={item.id}
              className={`rounded-2xl border p-4 flex items-center gap-3.5 transition-all ${
                item.available
                  ? 'border-slate-200/80 bg-white shadow-[0_2px_12px_rgba(15,23,42,0.04)] hover:border-slate-300/90'
                  : 'border-slate-200/70 bg-slate-50/90 opacity-75'
              }`}
            >
              {item.mediaUrl || item.mediaAssetId ? (
                <div className="w-14 h-14 rounded-2xl overflow-hidden border border-slate-200/80 bg-slate-900 shrink-0">
                  <MediaAsset src={item.mediaUrl} assetId={item.mediaAssetId} alt={item.name} />
                </div>
              ) : (
                <div className="w-14 h-14 rounded-2xl border border-[#00a8b5]/20 bg-[#ecfeff]/70 flex items-center justify-center text-[#008b96] shrink-0">
                  <UtensilsCrossed className="w-5 h-5" aria-hidden="true" />
                </div>
              )}

              <div className="flex-1 min-w-0">
                <div className="flex items-baseline gap-2">
                  <h4 className="text-[15px] font-display font-semibold text-slate-900 truncate">
                    {item.name}
                  </h4>
                  {item.featured && (
                    <span className="text-xs font-semibold text-[#008b96] shrink-0">Favorite</span>
                  )}
                </div>
                <div className="text-xs text-slate-500 truncate mt-0.5">
                  <span>
                    {(() => {
                      const names = getMenuItemCategoryIds(item)
                        .map((id) => categoryNameMap.get(id))
                        .filter((name): name is string => Boolean(name));
                      return names.length > 0 ? names.join(', ') : 'Uncategorized';
                    })()}
                  </span>
                  {item.dietaryNotes && (
                    <>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span>{item.dietaryNotes}</span>
                    </>
                  )}
                </div>
                {item.options && item.options.length > 0 && (
                  <div className="text-xs text-slate-600 mt-1 truncate">
                    <span className="font-medium text-slate-500">Options:</span>{' '}
                    {item.options
                      .map((opt) => `${opt.label} ($${opt.price.toFixed(2)})`)
                      .join(' · ')}
                  </div>
                )}
              </div>

              <div className="text-right shrink-0 pr-1">
                <div className="text-sm font-mono font-semibold text-slate-900 tabular-nums">
                  {(() => {
                    if (item.options && item.options.length > 0) {
                      const prices = item.options.map((opt) => opt.price);
                      const minPrice = Math.min(...prices);
                      const maxPrice = Math.max(...prices);
                      return minPrice === maxPrice
                        ? `$${minPrice.toFixed(2)}`
                        : `From $${minPrice.toFixed(2)}`;
                    }
                    return `$${item.price.toFixed(2)}`;
                  })()}
                </div>
                <button
                  type="button"
                  onClick={() => toggleAvailable(item.id)}
                  className={`text-xs font-semibold hover:underline whitespace-nowrap ${
                    item.available ? 'text-emerald-700' : 'text-red-600'
                  }`}
                >
                  {item.available ? 'In Stock' : "86'd / Out"}
                </button>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => toggleFeatured(item.id)}
                  title={item.featured ? 'Remove house favorite' : 'Mark house favorite'}
                  aria-label={item.featured ? 'Remove house favorite' : 'Mark house favorite'}
                  className={`min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl transition-colors ${
                    item.featured
                      ? 'text-[#008b96] bg-[#ecfeff]'
                      : 'text-slate-400 hover:text-[#008b96] hover:bg-[#ecfeff]'
                  }`}
                >
                  <Star className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => openEditItem(item)}
                  title="Edit item"
                  aria-label={`Edit ${item.name}`}
                  className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl text-slate-500 hover:text-[#008b96] hover:bg-[#ecfeff] transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => deleteItem(item.id)}
                  title="Delete item"
                  aria-label={`Delete ${item.name}`}
                  className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl text-slate-500 hover:text-red-700 hover:bg-red-50 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
