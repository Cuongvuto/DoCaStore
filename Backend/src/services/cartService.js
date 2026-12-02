import mongoose from 'mongoose';
import Cart from '../models/cartModel.js';
import Product from '../models/productsModel.js';
import User from '../models/userModel.js';
import { failure } from './commercePolicy.js';
import { transaction } from './orderService.js';

export async function changeCart(userId, productId, quantity, operation) {
  if (typeof productId !== 'string' || !/^[a-f\d]{24}$/i.test(productId)) throw failure(400, 'Mã sản phẩm không hợp lệ.');
  if (operation !== 'remove' && (!Number.isSafeInteger(quantity) || quantity < (operation === 'add' ? 1 : 0))) {
    throw failure(400, 'Số lượng phải là số nguyên hợp lệ.');
  }
  const id = new mongoose.Types.ObjectId(productId);
  return transaction(async session => {
    // Use the same user lock as checkout so concurrent tabs cannot overwrite a cart.
    const user = await User.findByIdAndUpdate(userId, { $inc: { checkoutVersion: 1 } }, { session });
    if (!user) throw failure(404, 'Tài khoản không còn tồn tại.');
    let cart = await Cart.findOne({ user_id: userId }).session(session);
    const created = !cart;
    if (!cart && operation !== 'add') throw failure(404, 'Không tìm thấy giỏ hàng.');
    if (!cart) cart = new Cart({ user_id: userId, items: [] });
    const index = cart.items.findIndex(item => item.product_id.equals(id));
    const removing = operation === 'remove' || quantity === 0;
    if (index === -1 && operation !== 'add') throw failure(404, 'Sản phẩm không tồn tại trong giỏ.');
    if (removing) {
      // A deleted or sold-out product must still be removable.
      cart.items.splice(index, 1);
    } else {
      const product = await Product.findById(id).select('stock').session(session);
      if (!product) throw failure(404, 'Sản phẩm không còn tồn tại.');
      const next = operation === 'add' ? (cart.items[index]?.quantity || 0) + quantity : quantity;
      if (!Number.isSafeInteger(next) || next < 1) throw failure(400, 'Số lượng vượt giới hạn cho phép.');
      if (next > product.stock) throw failure(409, 'Sản phẩm không đủ tồn kho. Vui lòng cập nhật số lượng.');
      if (index === -1) cart.items.push({ product_id: id, quantity: next });
      else cart.items[index].quantity = next;
    }
    await cart.save({ session });
    return { cart, created };
  });
}
