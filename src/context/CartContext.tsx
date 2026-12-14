import React, { createContext, useContext, useState, useEffect } from 'react';
import { isOrderable, maxCartQuantity } from '../utils/stockAvailability';
import { Product, CartItem } from '../types';
import { trackAddToCart } from '../utils/metaPixel';

interface CartContextType {
  items: CartItem[];
  addToCart: (product: Product, quantity?: number, options?: { openDrawer?: boolean }) => void;
  addBundleToCart: (entries: { product: Product; quantity: number }[], options?: { openDrawer?: boolean }) => void;
  removeFromCart: (productId: string) => void;
  updateQuantity: (productId: string, quantity: number) => void;
  clearCart: () => void;
  totalItemsCount: number;
  subtotalDZD: number;
  isCartOpen: boolean;
  setIsCartOpen: (open: boolean) => void;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem('top_laptop_cart');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [isCartOpen, setIsCartOpen] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem('top_laptop_cart', JSON.stringify(items));
    } catch (e) {
      console.error('Failed to save cart to localStorage', e);
    }
  }, [items]);

  const addToCart = (product: Product, quantity = 1, options?: { openDrawer?: boolean }) => {
    trackAddToCart(product, quantity);
    setItems(prev => {
      const existing = prev.find(item => item.product.id === product.id);
      if (existing) {
        return prev.map(item =>
          item.product.id === product.id
            ? { ...item, quantity: Math.min(item.quantity + quantity, maxCartQuantity(product)) }
            : item
        );
      }
      return [...prev, { product, quantity: Math.min(quantity, maxCartQuantity(product)) }];
    });
    if (options?.openDrawer !== false) {
      setIsCartOpen(true);
    }
  };

  const addBundleToCart = (
    entries: { product: Product; quantity: number }[],
    options?: { openDrawer?: boolean }
  ) => {
    const validEntries = entries.filter(e => isOrderable(e.product) && e.quantity > 0);
    if (validEntries.length === 0) return;

    validEntries.forEach(({ product, quantity }) => {
      trackAddToCart(product, quantity);
    });

    setItems(prev => {
      const next = [...prev];
      for (const { product, quantity } of validEntries) {
        const idx = next.findIndex(item => item.product.id === product.id);
        const maxStock = maxCartQuantity(product);
        if (idx !== -1) {
          next[idx] = {
            ...next[idx],
            quantity: Math.min(next[idx].quantity + quantity, maxStock),
          };
        } else {
          next.push({ product, quantity: Math.min(quantity, maxStock) });
        }
      }
      return next;
    });

    if (options?.openDrawer) {
      setIsCartOpen(true);
    }
  };

  const removeFromCart = (productId: string) => {
    setItems(prev => prev.filter(item => item.product.id !== productId));
  };

  const updateQuantity = (productId: string, quantity: number) => {
    if (quantity <= 0) {
      removeFromCart(productId);
      return;
    }
    setItems(prev =>
      prev.map(item => {
        if (item.product.id === productId) {
          const maxStock = maxCartQuantity(item.product);
          return { ...item, quantity: Math.min(quantity, maxStock) };
        }
        return item;
      })
    );
  };

  const clearCart = () => {
    setItems([]);
  };

  const totalItemsCount = items.reduce((acc, item) => acc + item.quantity, 0);
  const subtotalDZD = items.reduce((acc, item) => acc + item.product.priceDZD * item.quantity, 0);

  return (
    <CartContext.Provider
      value={{
        items,
        addToCart,
        addBundleToCart,
        removeFromCart,
        updateQuantity,
        clearCart,
        totalItemsCount,
        subtotalDZD,
        isCartOpen,
        setIsCartOpen,
      }}
    >
      {children}
    </CartContext.Provider>
  );
};

export const useCart = (): CartContextType => {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return context;
};
